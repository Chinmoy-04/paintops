# PaintOps architecture

Four views of the same system: the services, the agent graph, one defect from start to
end, and where it runs. Everything is synthetic.

## 1. The services

```mermaid
flowchart LR
    subgraph sources["Where events come from"]
        CAM["Synthetic camera events and images"]
        SIM["n8n: line simulator"]
    end
    subgraph people["People"]
        UI["React control room"]
        MP["Mailpit inbox"]
    end
    subgraph core["PaintOps"]
        N8N["n8n: webhook, emails, escalation"]
        API["API: FastAPI + LangGraph"]
        PG[("Postgres + pgvector: business data, checkpoints, memory")]
        IDX[("SOP index: Chroma + BM25")]
    end
    subgraph models["Models"]
        VIS["vision: MobileNetV3, ONNX on CPU"]
        MAF["equipment-agent: Microsoft Agent Framework"]
        LLM["vLLM on the GPU: Qwen2.5-3B, base and fine-tuned"]
    end
    subgraph seeing["Observability"]
        LF["Langfuse: traces"]
        PR["Prometheus: metrics"] --> GR["Grafana: 2 dashboards"]
    end
    CAM --> N8N
    CAM --> API
    SIM --> API
    N8N --> API
    API <-->|"REST and SSE"| UI
    N8N -->|"polls the outbox"| API
    N8N --> MP
    API <--> PG
    API --> IDX
    API -->|"/classify"| VIS
    API -->|"A2A"| MAF
    MAF -->|"read-only plant data"| API
    API -->|"OpenAI-compatible API"| LLM
    MAF --> LLM
    API --> LF
    MAF --> LF
    PR -->|"scrapes /metrics"| API
```

With `DEMO_MODE=true` (the default) a scripted model replaces vLLM. Everything else is
the same, and no GPU is needed.

## 2. The agent graph

Built in [`app/graph/builder.py`](../app/graph/builder.py). Yellow nodes wait for a person.

```mermaid
flowchart TD
    IN["intake"] --> CD["classify_defect: vision model, images only"]
    CD -->|"invalid event"| RI["record_invalid"]
    CD -->|"below 0.9 or vision down"| LI["label_image"]
    CD -->|"no defect"| ND["record_no_defect"]
    LI -->|"no defect"| ND
    LI -->|"defect"| TR
    CD -->|"defect"| TR["triage: recurrence, by SQL"]
    TR --> RM["recall_memory: similar past cases"]
    RM --> PL["plan_investigation: fixed map, may add"]
    PL --> ENV["environment"] & EQ["equipment"] & PR["process"] & HI["history"]
    ENV & EQ & PR & HI --> SY["synthesise: findings, severity"]
    SY --> CR["critique"]
    CR -.->|"send back, once"| PL2["the named specialists again"]
    PL2 -.-> SY
    CR --> RD{"route_decision: Python policy"}
    RD -->|"monitor"| RO["record_observation"]
    RD -->|"action required"| DT["draft_ticket"]
    DT --> HR["human_review"]
    HR -->|"revise, at most twice"| DT
    HR -->|"approve"| CT["create_ticket"]
    HR -->|"reject"| RJ["record_rejection"]
    CT & RJ --> NO["notify: outbox and memory"]
    classDef wait fill:#f0c23c,stroke:#8a6d10,color:#1b1b1b
    class LI,HR wait
```

What the model may and may not do:

| The model | Plain Python |
|---|---|
| picks tool calls | runs the tools (SQL, search, plant data) |
| writes each finding, checked against a schema | caps the confidence of a finding its tools do not support |
| may ask for one more specialist or round | keeps the fixed specialists; allows one extra round |
| cannot touch severity above "medium" or the route | decides severity, the route, and whether a ticket is drafted |
| cannot create a ticket | creates one, only after a person approves |

## 3. One defect, from start to end

```mermaid
sequenceDiagram
    autonumber
    participant L as Paint line
    participant A as API
    participant G as Agent graph
    participant P as Postgres
    participant R as Reviewer
    participant N as n8n
    L->>A: event (through the n8n webhook)
    A->>P: store event and investigation
    A-->>L: 202 and a stream address
    A->>G: start the run
    G->>P: recurrence, similar cases
    par in parallel
        G->>G: environment, equipment, process, history
    end
    G->>G: synthesise, critique, route
    G->>P: draft ticket, checkpoint, notification
    Note over G: paused, nothing runs
    N->>P: pending notifications (through the API)
    N->>R: email: approval needed
    R->>A: revise, with a comment
    A->>G: resume, new draft, pause again
    R->>A: approve
    A->>G: resume
    G->>P: one ticket, one memory, one notification
    N->>R: email: ticket created
```

Every step is stored and streamed as it happens. The investigation id, without its
dashes, is the Langfuse trace id, so the UI, the trace, the metrics and the logs join up.

## 4. Where it runs

| | Docker Compose | kind + Helm | Public demo |
|---|---|---|---|
| For | everyday use | learning Kubernetes | showing it for free |
| A run executes in | the API process | worker Pods, from a Postgres queue | worker Pods, from a Postgres queue |
| Model | scripted, or vLLM with `--profile gpu` | scripted, or vLLM on the host | scripted |
| UI | nginx container | nginx behind Traefik | Vercel |
| Writes | anyone on the machine | anyone on the machine | refused without the API key |
| Guide | [README](../README.md#docker-compose) | [`deploy/README.md`](../deploy/README.md) | [`deploy/oracle/README.md`](../deploy/oracle/README.md) |

```mermaid
flowchart LR
    PR["Pull request"] --> CI["lint, tests on SQLite and Postgres, evaluation gate, web build, Helm lint"]
    CI --> IMG["4 images, amd64 and arm64, scanned"]
    IMG -->|"main and v* tags"| REG["GitHub Container Registry"]
    REG --> VM["Oracle VM: k3s + Helm chart"]
    PR -->|"main"| V["Vercel: UI"]
    V -->|"HTTPS, read-only"| VM
```

While Oracle has no free capacity, the public demo is smaller: the API on Render, the data on Neon, and a daily GitHub
Actions job that runs the full stack against Neon ([`deploy/render/README.md`](../deploy/render/README.md)).
