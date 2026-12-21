# PaintOps on Kubernetes (Phase 13)

The public demo (Oracle VM + Vercel) has its own guide: [`oracle/README.md`](oracle/README.md).

A local cluster with [kind](https://kind.sigs.k8s.io/), first with plain manifests
(`deploy/k8s/`), then the whole stack as a Helm chart (`deploy/helm/paintops/`).
Compose (`docker compose up`) stays the everyday way to run PaintOps; this is the same
system as Kubernetes runs it.

```
                    http://*.localhost:8090  (kind maps it to NodePort 30080)
                                 |
                        Traefik (Ingress controller)
        paintops.localhost       |         langfuse / grafana / prometheus / n8n / mailpit .localhost
      /api -> api   / -> web     |
                                 v
  web (nginx) ----> api x2..5 (HPA) --- run_jobs ---> worker x2 ---> equipment-agent (A2A), vision
                        |      ^      (Postgres queue)    |
                        |      +---- investigation_steps --+
                        v                                  v
                  postgres-0 (StatefulSet)          vLLM on the host GPU (outside the cluster)
```

## What runs where

| Piece | Kind | Why |
|---|---|---|
| `postgres` | StatefulSet + headless Service + volume | Stable name and its own disk |
| `init-r<revision>` | Job | Tables, seed, SOP index, model download; writes `.init-done` |
| `api` | Deployment (2-5 Pods, HPA on CPU) | HTTP only: queues runs, streams steps |
| `worker` | Deployment (2 Pods) | `python -m app.worker`: runs the agent graphs from the queue |
| `web`, `vision`, `equipment-agent` | Deployments | As in Compose |
| `n8n`, `mailpit` | Deployments (chart only) | Workflows and the mail catcher |
| Langfuse (`langfuse-web`, `-worker`, `clickhouse`, `langfuse-redis`, `langfuse-minio`) | Deployments / StatefulSets (chart only) | Traces |
| `prometheus`, `grafana` | Deployments (chart only) | Pod discovery, cAdvisor, dashboards |
| vLLM | **not in the cluster** | Stays on the host GPU (Compose `--profile gpu`); reached at `http://host.docker.internal:8001/v1` |

**The job queue.** With `RUN_EXECUTOR=queue` (set in the cluster; Compose keeps the
default `inline`), the API inserts a row in `run_jobs` for each run. A worker takes the
oldest one with `SELECT ... FOR UPDATE SKIP LOCKED`, runs it, and stores its steps as
before. Every API Pod reads the new steps from `investigation_steps` and feeds its SSE
streams, so a browser can be on any API Pod. API Pods and workers scale separately. On
SIGTERM a worker takes no new job, waits up to 25 s for its runs, then returns the rest to
the queue. The next worker continues them from their last checkpoint (`mode = continue`).

## Tools (Windows)

- Docker Desktop (`D:\Docker\DockerDesktop`). `kubectl` comes with it, in `resources\bin`.
- `kind` 0.33.0 and `helm` 4.3.3, both from their GitHub releases with the published
  SHA-256 checked, in `~/bin`.

## 1. Cluster, Ingress controller, metrics-server

```bash
kind create cluster --config deploy/kind/cluster.yaml
helm repo add traefik https://traefik.github.io/charts
helm repo add metrics-server https://kubernetes-sigs.github.io/metrics-server/
helm install traefik traefik/traefik --version 43.3.1 -n traefik --create-namespace -f deploy/kind/traefik-values.yaml --wait
# The HPA reads Pod CPU from metrics-server; kind's kubelet certificates are self-signed.
helm install metrics-server metrics-server/metrics-server --version 3.14.0 -n kube-system --set 'args={--kubelet-insecure-tls}' --wait
```

Traefik, not ingress-nginx: ingress-nginx was retired in March 2026 (its repository is
archived), and kind ships no Ingress controller on Windows.

## 2. Images

kind cannot read your local Docker images: load them into the node. The web image is
built with an empty `VITE_API_BASE`, so the browser calls the API on the page's own host.

```bash
docker build -t paintops-api:k8s .
docker build -t paintops-web:k8s --target runtime --build-arg VITE_API_BASE= web
docker build -t paintops-vision:k8s -f vision/Dockerfile .
docker build -t paintops-equipment-agent:k8s -f agents/equipment_maf/Dockerfile .
kind load docker-image --name paintops paintops-api:k8s paintops-web:k8s paintops-vision:k8s paintops-equipment-agent:k8s
```

## 3a. Plain manifests (the PaintOps core)

```bash
kubectl apply -f deploy/k8s/
kubectl -n paintops wait --for=condition=complete job/init --timeout=15m
kubectl -n paintops get pods
```

The UI is at http://paintops.localhost:8090. Remove it with `kubectl delete namespace
paintops` before installing the chart (both use the namespace `paintops`).

## 3b. The Helm chart (everything)

```bash
helm install paintops deploy/helm/paintops -n paintops --create-namespace
kubectl -n paintops get pods -w          # Langfuse's first start takes a few minutes
```

| URL | What |
|---|---|
| http://paintops.localhost:8090 | Control room |
| http://langfuse.localhost:8090 | Traces (admin@paintops.local / `paintops-dev`) |
| http://grafana.localhost:8090 | Dashboards: PaintOps — Kubernetes (home), agent health, plant quality |
| http://prometheus.localhost:8090 | Targets: one per API and worker Pod, `paintops-plant`, `kubernetes-cadvisor` |
| http://n8n.localhost:8090 | Workflows |
| http://mailpit.localhost:8090 | Emails |

Values worth knowing (`deploy/helm/paintops/values.yaml`): `demoMode`, `llm.baseUrl`,
`api.autoscaling.*`, `worker.replicas`, `worker.concurrency`, `langfuse.enabled` (about
3 GB of memory), `monitoring.enabled`, `secrets.*` (development values: set your own).

**Real model.** Start vLLM on the host (`docker compose --profile gpu up -d vllm`), then
`helm upgrade paintops deploy/helm/paintops -n paintops --reuse-values --set demoMode=false`.

## Exercises that were run

```bash
# Autoscaling: load the API from inside the cluster and watch it go 2 -> 5 -> 2.
kubectl -n paintops run load --image=busybox:1.37 --restart=Never -- sh -c \
  'for i in 1 2 3 4 5 6 7 8; do (while true; do wget -q -O /dev/null http://api:8000/api/investigations?limit=200; done) & done; sleep 150'
kubectl -n paintops get hpa api -w

# A rolling update that cannot finish, and the rollback.
helm upgrade paintops deploy/helm/paintops -n paintops --reuse-values --set images.api=paintops-api:does-not-exist
kubectl -n paintops get pods        # new Pods ErrImageNeverPull; the old ones keep serving (maxUnavailable 0)
helm history paintops -n paintops
helm rollback paintops <last good revision> -n paintops --wait

# Workers: scale them, or replace them while they are busy (the drain, then the queue).
kubectl -n paintops scale deploy/worker --replicas=3
kubectl -n paintops rollout restart deploy/worker
```

## Things to know

- **`enableServiceLinks: false`** on every Pod. Kubernetes otherwise sets
  `<SERVICE>_PORT=tcp://...` for each Service in the namespace. The Service
  `equipment-agent` then sets `EQUIPMENT_AGENT_PORT`, the agent's own port setting, and it
  crashes at start.
- **One index volume (ReadWriteOnce).** The API and worker Pods share it, which works
  because kind has one node. A multi-node cluster needs ReadWriteMany storage or the index
  built into the image.
- **Plant gauges.** Each API Pod reports the same database counts. Prometheus therefore
  drops them from the per-Pod job and reads them once through the `api` Service
  (`paintops-plant`), so the Compose dashboards' `sum()` counts each row once.
- **The chart's `files/`** are copies of `n8n/` and `observability/grafana/`, because a
  chart can only read its own folder. `tests/test_helm_chart.py` fails when they drift
  apart.
- **Langfuse links** on the two Compose dashboards still point to `localhost:3000`. The
  exemplar links use `langfuse.localhost:8090`.
