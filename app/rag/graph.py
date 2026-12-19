"""The plant knowledge graph (Postgres tables `kg_entities`, `kg_relations`) and GraphRAG.

Built from the seeded plant and the corpus front matter:

    booth    --on_line-->      line
    booth    --has-->          equipment        (BOOTH-03:spray_nozzle, from maintenance logs)
    batch    --used_in-->      booth
    batch    --of_material-->  material
    defect   --addressed_by--> document         (procedures and troubleshooting guides)
    incident --involved-->     booth / batch / material
    incident --showed-->       defect

`graph_lookup` answers multi-hop questions by combining both halves of GraphRAG: a
breadth-first walk finds the documents connected to an entity (BOOTH-05 → its batch →
material BC-SILVER-455 → a past incident with the same material), then retrieval, limited
to those documents, picks the passage of each that best matches the event's defect.
"""

from __future__ import annotations

from collections import deque
from typing import Any

from sqlalchemy import delete, or_, select
from sqlalchemy.orm import Session

from app.database.models import Booth, KgEntity, KgRelation, MaintenanceLog, MaterialBatch
from app.rag.corpus import load_corpus
from app.rag.query import DEFECT_TERMS
from app.schemas.event import DEFECT_TYPES

MAX_HOPS = 3
MAX_DOCUMENTS = 6


def defect_node(defect: str) -> str:
    return f"defect:{defect}"


def build_knowledge_graph(session: Session) -> dict[str, int]:
    """Replace the graph with one built from the current plant tables and corpus."""
    session.execute(delete(KgRelation))
    session.execute(delete(KgEntity))
    entities: dict[str, KgEntity] = {}
    edges: set[tuple[str, str, str]] = set()

    def node(entity_id: str, kind: str, label: str, **props: Any) -> str:
        if entity_id not in entities:
            entities[entity_id] = KgEntity(entity_id=entity_id, kind=kind, label=label, props_json=props or None)
        return entity_id

    for booth in session.scalars(select(Booth)):
        b = node(booth.booth_id, "booth", f"{booth.booth_id} ({booth.booth_type})", booth_type=booth.booth_type)
        line = node(booth.production_line, "line", booth.production_line)
        edges.add((b, "on_line", line))
    for component, booth_id in session.execute(select(MaintenanceLog.component, MaintenanceLog.booth_id).distinct()):
        eq = node(f"{booth_id}:{component}", "equipment", f"{component.replace('_', ' ')} ({booth_id})", component=component)
        edges.add((booth_id, "has", eq))
    for batch in session.scalars(select(MaterialBatch)):
        bt = node(batch.batch_id, "batch", batch.batch_id, supplier=batch.supplier, viscosity_s=batch.viscosity_s)
        mat = node(batch.material, "material", batch.material)
        edges.add((bt, "used_in", batch.booth_id))
        edges.add((bt, "of_material", mat))
    for defect in DEFECT_TYPES:
        node(defect_node(defect), "defect", defect.replace("_", " "))

    for doc in load_corpus().docs.values():
        d = node(doc.doc_id, "document", doc.title, doc_type=doc.doc_type)
        defects = [x for x in doc.defects if x in DEFECT_TYPES]
        if doc.doc_type == "incident":
            for defect in defects:
                edges.add((d, "showed", defect_node(defect)))
            for booth_id in doc.booths:
                if booth_id in entities:
                    edges.add((d, "involved", booth_id))
            for material in doc.materials:
                edges.add((d, "involved", node(material, "material", material)))
            for batch_id in doc.batches:
                bt = node(batch_id, "batch", batch_id, source="incident report")
                edges.add((d, "involved", bt))
                for material in doc.materials:
                    edges.add((bt, "of_material", material))
        else:
            for defect in defects:
                edges.add((defect_node(defect), "addressed_by", d))

    session.add_all(entities.values())
    session.flush()
    session.add_all(KgRelation(source_id=s, relation=r, target_id=t) for s, r, t in sorted(edges))
    session.flush()
    return {"entities": len(entities), "relations": len(edges)}


def _entity_dict(e: KgEntity) -> dict[str, Any]:
    return {"id": e.entity_id, "kind": e.kind, "label": e.label, **(e.props_json or {})}


def _edge_text(rel: KgRelation) -> str:
    return f"{rel.source_id} --{rel.relation}--> {rel.target_id}"


def neighbourhood(session: Session, entity_id: str, hops: int = 1) -> dict[str, Any]:
    """Entities and relations within `hops` of an entity (for the graph explorer)."""
    seen = {entity_id}
    frontier = {entity_id}
    relations: dict[int, KgRelation] = {}
    for _ in range(hops):
        if not frontier:
            break
        rows = session.scalars(
            select(KgRelation).where(or_(KgRelation.source_id.in_(frontier), KgRelation.target_id.in_(frontier)))
        ).all()
        nxt = set()
        for rel in rows:
            relations[rel.relation_id] = rel
            for other in (rel.source_id, rel.target_id):
                if other not in seen:
                    seen.add(other)
                    nxt.add(other)
        frontier = nxt
    entities = session.scalars(select(KgEntity).where(KgEntity.entity_id.in_(seen))).all()
    return {
        "entities": [_entity_dict(e) for e in entities],
        "relations": [
            {"source": r.source_id, "relation": r.relation, "target": r.target_id} for r in relations.values()
        ],
    }


def _paths_to_documents(session: Session, start: str, hops: int) -> dict[str, list[KgRelation]]:
    """Breadth-first walk (edges in either direction); the first path found to each document.

    Defect nodes are not walked through: every SOP for a defect would be "related" to every
    booth that ever showed it, which says nothing about this booth.
    """
    docs = {e.entity_id for e in session.scalars(select(KgEntity).where(KgEntity.kind == "document"))}
    parent: dict[str, tuple[str, KgRelation] | None] = {start: None}
    queue = deque([(start, 0)])
    while queue:
        current, depth = queue.popleft()
        if depth == hops or (current.startswith("defect:") and current != start) or (current in docs and current != start):
            continue
        rows = session.scalars(
            select(KgRelation).where(or_(KgRelation.source_id == current, KgRelation.target_id == current))
        ).all()
        for rel in rows:
            other = rel.target_id if rel.source_id == current else rel.source_id
            if other not in parent:
                parent[other] = (current, rel)
                queue.append((other, depth + 1))
    paths: dict[str, list[KgRelation]] = {}
    for doc_id in docs & parent.keys():
        if doc_id == start:
            continue
        path, node = [], doc_id
        while parent[node] is not None:
            prev, rel = parent[node]  # type: ignore[misc]
            path.append(rel)
            node = prev
        paths[doc_id] = list(reversed(path))
    return paths


def graph_lookup(session: Session, entity_id: str, *, defect: str | None = None, hops: int = MAX_HOPS) -> dict[str, Any]:
    """An entity's relations and the documents linked to it, with their best passage."""
    from app.rag.pipeline import search

    entity = session.get(KgEntity, entity_id)
    if entity is None:
        return {"entity_id": entity_id, "found": False, "error": "unknown entity", "related_documents": []}
    direct = session.scalars(
        select(KgRelation).where(or_(KgRelation.source_id == entity_id, KgRelation.target_id == entity_id))
    ).all()
    corpus = load_corpus()
    related = []
    for doc_id, path in _paths_to_documents(session, entity_id, hops).items():
        doc = corpus.docs.get(doc_id)
        if doc is None:
            continue
        related.append(
            {
                "doc_id": doc_id,
                "title": doc.title,
                "doc_type": doc.doc_type,
                "hops": len(path),
                "path": [_edge_text(r) for r in path],
                "matches_defect": defect is not None and defect in doc.defects,
            }
        )
    # Documents about the event's defect first, then the closest.
    related.sort(key=lambda r: (not r["matches_defect"], r["hops"], r["doc_id"]))
    related = related[:MAX_DOCUMENTS]
    for row in related:
        if defect in DEFECT_TERMS:
            best = search(DEFECT_TERMS[defect], doc_ids={row["doc_id"]}, top_k=1).results
            if best:
                row["chunk_id"], row["quote"] = best[0]["chunk_id"], best[0]["quote"]
        else:
            # No defect to match: the opening of the document's first real section.
            chunk = next(c for c in corpus.chunks if c.doc_id == row["doc_id"] and not c.parent_id.endswith("#s0"))
            row["chunk_id"], row["quote"] = chunk.chunk_id, chunk.text
    return {
        "entity_id": entity_id,
        "found": True,
        "entity": _entity_dict(entity),
        "relations": sorted(_edge_text(r) for r in direct),
        "related_documents": related,
    }


def search_entities(session: Session, text: str = "", kind: str | None = None, limit: int = 50) -> list[dict[str, Any]]:
    stmt = select(KgEntity)
    if text:
        like = f"%{text}%"
        stmt = stmt.where(or_(KgEntity.entity_id.ilike(like), KgEntity.label.ilike(like)))
    if kind:
        stmt = stmt.where(KgEntity.kind == kind)
    return [_entity_dict(e) for e in session.scalars(stmt.order_by(KgEntity.kind, KgEntity.entity_id).limit(limit))]
