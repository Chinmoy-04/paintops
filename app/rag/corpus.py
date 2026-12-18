"""The synthetic SOP corpus: documents, their sections (parents) and small chunks (children).

Each Markdown file in `SOP_DIR` starts with a front-matter block:

    ---
    doc_id: SOP-PAINT-002
    doc_type: procedure | troubleshooting | incident
    defects: orange_peel            (or "all")
    booth_types: clear              (primer, base, clear, or "all")
    equipment: spray_nozzle, booth_hvac      (optional)
    booths / batches / materials: ...        (incident reports, optional)
    ---

Retrieval searches the small chunks (precise matches); parent-document expansion then
returns the whole section a chunk came from (enough context to act on).
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

from app.config import get_settings

DOC_ID_RE = re.compile(r"\b(?:SOP|TSG|INC)-PAINT-\d+\b")
CHUNK_CHARS = 200
LIST_KEYS = ("defects", "booth_types", "equipment", "booths", "batches", "materials")


@dataclass(frozen=True)
class Section:
    parent_id: str
    doc_id: str
    heading: str
    text: str


@dataclass(frozen=True)
class Chunk:
    chunk_id: str
    doc_id: str
    parent_id: str
    text: str
    # The text that is indexed: the chunk with its document title and section heading in
    # front, so "Inspection checks: 1. Confirm ..." still says which defect it is about.
    index_text: str


@dataclass(frozen=True)
class Doc:
    doc_id: str
    title: str
    doc_type: str
    defects: tuple[str, ...]
    booth_types: tuple[str, ...]
    body: str
    path: str
    equipment: tuple[str, ...] = ()
    booths: tuple[str, ...] = ()
    batches: tuple[str, ...] = ()
    materials: tuple[str, ...] = ()
    sections: tuple[Section, ...] = field(default=(), repr=False)

    def addresses(self, defect: str | None) -> bool:
        return defect is None or defect in self.defects or "all" in self.defects

    def fits_booth(self, booth_type: str | None) -> bool:
        return booth_type is None or booth_type in self.booth_types or "all" in self.booth_types


@dataclass(frozen=True)
class Corpus:
    docs: dict[str, Doc]
    chunks: tuple[Chunk, ...]
    fingerprint: str

    def section(self, parent_id: str) -> Section:
        doc_id = parent_id.split("#", 1)[0]
        return next(s for s in self.docs[doc_id].sections if s.parent_id == parent_id)


def parse_front_matter(text: str) -> tuple[dict[str, str], str]:
    if not text.startswith("---"):
        return {}, text
    head, _, body = text[3:].partition("\n---")
    meta = {}
    for line in head.strip().splitlines():
        key, _, value = line.partition(":")
        meta[key.strip()] = value.strip()
    return meta, body.lstrip("-").lstrip("\n")


def _split_sections(doc_id: str, body: str) -> list[tuple[str, str]]:
    """(heading, text) per `## ` section; the part before the first one is the header."""
    sections: list[tuple[str, str]] = []
    heading, lines = "Header", []
    for line in body.splitlines():
        if line.startswith("## "):
            if "".join(lines).strip():
                sections.append((heading, "\n".join(lines).strip()))
            heading, lines = line[3:].strip(), []
        else:
            lines.append(line)
    if "".join(lines).strip():
        sections.append((heading, "\n".join(lines).strip()))
    return sections


_ITEM = re.compile(r"^\s*(?:[-*]|\d+\.|\|)")


def _child_texts(text: str) -> list[str]:
    """Small pieces of a section: paragraphs, and list items / table rows one by one,
    merged up to CHUNK_CHARS. Smaller than the section, so a match is precise and parent
    expansion has something to add."""
    pieces: list[str] = []
    for block in (b.strip() for b in re.split(r"\n\s*\n", text)):
        if not block:
            continue
        lines = block.splitlines()
        if all(_ITEM.match(line) or not line.strip() for line in lines):
            pieces.extend(line.strip() for line in lines if line.strip())
        else:
            pieces.append(block)
    out: list[str] = []
    for piece in pieces:
        if out and len(out[-1]) + len(piece) + 1 <= CHUNK_CHARS:
            out[-1] = f"{out[-1]}\n{piece}"
        else:
            out.append(piece)
    return out


def _parse_doc(path: Path) -> tuple[Doc, list[Chunk]]:
    meta, body = parse_front_matter(path.read_text(encoding="utf-8"))
    match = DOC_ID_RE.search(meta.get("doc_id", "")) or DOC_ID_RE.search(path.stem)
    doc_id = match.group(0) if match else path.stem
    title = next((line[2:].strip() for line in body.splitlines() if line.startswith("# ")), path.stem)
    lists = {
        key: tuple(v.strip() for v in meta.get(key, "").split(",") if v.strip()) for key in LIST_KEYS
    }
    sections: list[Section] = []
    chunks: list[Chunk] = []
    for si, (heading, text) in enumerate(_split_sections(doc_id, body)):
        parent_id = f"{doc_id}#s{si}"
        sections.append(Section(parent_id=parent_id, doc_id=doc_id, heading=heading, text=text))
        for ci, child in enumerate(_child_texts(text)):
            chunks.append(
                Chunk(
                    chunk_id=f"{parent_id}c{ci}",
                    doc_id=doc_id,
                    parent_id=parent_id,
                    text=child,
                    index_text=f"{title} — {heading}\n{child}",
                )
            )
    doc = Doc(
        doc_id=doc_id,
        title=title,
        doc_type=meta.get("doc_type", "procedure"),
        defects=lists["defects"] or ("all",),
        booth_types=lists["booth_types"] or ("all",),
        body=body,
        path=str(path),
        equipment=lists["equipment"],
        booths=lists["booths"],
        batches=lists["batches"],
        materials=lists["materials"],
        sections=tuple(sections),
    )
    return doc, chunks


def _fingerprint(sop_dir: Path) -> str:
    """A hash of every file's name and bytes: the same corpus gives the same value anywhere."""
    digest = hashlib.sha256()
    for path in sorted(sop_dir.glob("*.md")):
        digest.update(path.name.encode() + b"\0" + path.read_bytes() + b"\0")
    return digest.hexdigest()[:16]


@lru_cache(maxsize=4)
def _load(sop_dir: str, fingerprint: str) -> Corpus:
    docs: dict[str, Doc] = {}
    chunks: list[Chunk] = []
    for path in sorted(Path(sop_dir).glob("*.md")):
        doc, doc_chunks = _parse_doc(path)
        docs[doc.doc_id] = doc
        chunks.extend(doc_chunks)
    return Corpus(docs=docs, chunks=tuple(chunks), fingerprint=fingerprint)


def load_corpus() -> Corpus:
    """The parsed corpus, re-read only when a file in SOP_DIR changes."""
    sop_dir = Path(get_settings().sop_dir)
    return _load(str(sop_dir), _fingerprint(sop_dir))
