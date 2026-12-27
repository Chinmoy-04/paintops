# PaintOps

**Agents that investigate, a person who decides.**

A paint shop's cameras flag defects all day. One is usually noise. The same one coming back in the same booth is not.
PaintOps does the first hour of looking things up, then stops and asks.

![A defect is reported, four agents investigate it, a person approves, and one ticket is created](docs/demo.gif)

> Everything here is **synthetic**: the plant, the defects, the procedures and the tickets. PaintOps is not connected to real
> equipment.

## How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/graph-dark.svg">
  <img alt="The agent graph. A report is taken in; a photo is classified, and a person names it when it is unclear. Triage, memory and a plan come next. Four specialists work at once, their findings are joined, and a critic can send agents back once. A fixed rule records the case or drafts a ticket. A person approves, rejects or asks for a change. Approval creates one ticket." src="docs/media/graph-light.svg">
</picture>

| Who | What they do |
|---|---|
| **Environment, Equipment, Process, History** | Look up the booth's air, its maintenance, the paint and procedures, and earlier cases |
| **Critic** | Compares each claim with what the tools returned; can send an agent back once |
| **Python, not the model** | Decides severity, the route, and whether a ticket is drafted |
| **You** | Approve, ask for a change, or reject. No ticket exists without it |

## A look inside

| Solid turns to X-ray while agents work | Fly from the plant into any booth | "Has this happened before?" |
|---|---|---|
| ![The booth turns into glowing lines while the specialists look at it](docs/media/xray.gif) | ![The camera flies from the control room into booth 7](docs/media/booth.gif) | ![A trail through the plant links a booth to an old report](docs/media/trail.gif) |

## Does it work?

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/results-dark.svg">
  <img alt="Before and after: finding the right procedure 0.61 to 0.95, false alarms 100% to 7%, claims backed by tool results 0.64 to 0.84, planted problems found 93% to 96%" src="docs/media/results-light.svg">
</picture>

All 40 test cases take the right route with every model tried, and no evaluation run has created a ticket without approval.
I planted the problems and wrote the labels, so these numbers compare versions of this system. They do not predict a real paint shop.

## Try it

You need Docker. No GPU and no keys.

```bash
docker compose up --build
```

Open **http://localhost:8080**, choose *Watch it work*, and start an investigation.

## Built with

| Layer | Tools |
|---|---|
| Interface | React, Three.js (React Three Fiber) |
| Agents | Python, FastAPI, LangGraph, Microsoft Agent Framework, A2A |
| Memory and search | Postgres with pgvector, Chroma |
| Models | vLLM, PyTorch, ONNX, QLoRA |
| Automation and monitoring | n8n, Langfuse, Prometheus, Grafana |
| Delivery | Docker, Kubernetes, Helm, GitHub Actions |

## Read more

| | |
|---|---|
| [The story](docs/PORTFOLIO.md) | The decisions, the numbers, and what went wrong |
| [How it works](docs/HOW_IT_WORKS.md) | Agents, search, data, automation, monitoring, limits |
| [Diagrams](docs/ARCHITECTURE.md) | Services, the agent graph, one defect from start to end |
| [Models and evaluation](docs/MODELS.md) | The vision model, fine-tuning, and how quality is measured |
| [Running it](docs/RUNNING.md) | Every service, settings, the real model, Kubernetes, tests |
| [Demo script](docs/DEMO.md) | Three minutes, or a longer walkthrough |
| [Credits](CREDITS.md) | The car model, fonts and animation |
