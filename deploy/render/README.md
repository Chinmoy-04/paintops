# The public demo: UI on Vercel, API on Render, data on Neon

```
 visitor's browser
   |-- https://<project>.vercel.app      Vercel: the React UI (static files)
   '-- https://<name>.onrender.com       Render (free): the API, read-only, no PyTorch
                                            '-- Neon (free): Postgres 17 + pgvector
 GitHub Actions, once a day or by hand    the full stack (API, equipment agent over A2A,
   ("Demo data")                          vision model) runs the agents and fills Neon
```

Visitors can open every page: the 3D story, recorded runs, investigations with their steps and
checkpoints, tickets, images with heatmaps, live retrieval (BM25, vectors, reranker), the
knowledge graph and Observability. Only a request with the API key can change anything. Not
included: n8n, Mailpit, Langfuse, Grafana and the fine-tuned model. Show those from
your own computer with Docker Compose ([`docs/DEMO.md`](../../docs/DEMO.md)).

Do the steps in this order. All three accounts are free and can use your GitHub sign-in.

## 1. Merge

Merge the pull request into `main` and wait until its CI is green. Render and Vercel both read `main`.

## 2. Neon (the database)

1. https://console.neon.tech: **New project**. Name `paintops`, Postgres **17**, region
   **AWS Europe Central 1 (Frankfurt)**, the same place as in `render.yaml`.
2. **Connect**: switch **Connection pooling off**, then copy the connection string
   (`postgresql://...`). The host must not contain `-pooler`.

It is a password. Paste it only in steps 3 and 4.

## 3. GitHub (fill the database)

1. Repository > **Settings > Secrets and variables > Actions > New repository secret**:
   name `NEON_DATABASE_URL`, value the connection string.
2. **Actions > Demo data > Run workflow**. Its last lines must be `image ...: ...`. It then
   runs every day at 03:17 UTC, so the data never looks old.

The job deletes every investigation in that database first. Never give it another database.

## 4. Render (the API)

1. https://dashboard.render.com: **New > Blueprint**, connect this repository. Render reads
   `render.yaml`.
2. Paste the connection string as `DATABASE_URL`, then **Deploy Blueprint**. The first build
   takes several minutes.
3. Copy the service's address, `https://paintops-api....onrender.com`. Open `<address>/health`:
   it must say `"database": "ok"` and `"read_only": true`.

## 5. Vercel (the UI)

**Add New > Project**, import this repository, then:

| Setting | Value |
|---|---|
| Root Directory | `web` |
| Framework Preset | Vite (detected; leave the build settings alone, `web/vercel.json` has them) |
| Environment variable | `VITE_API_BASE` = the address from step 4, without a `/` at the end |

**Deploy**. `VITE_API_BASE` is compiled into the page: after changing it, redeploy.

## 6. Check

- [ ] The site opens, and **Control room** shows cases. The bar at the top says *Public read-only demo*.
- [ ] **Retrieval** shows an example search with vectors and the reranker.
- [ ] `https://<address>/api/scenarios/booth08_minor` refuses a POST without the key (403):

```powershell
Invoke-RestMethod -Method Post "https://<address>/api/scenarios/booth08_minor"
```

## On the day of the demo

1. **Five minutes before**, open the site and wait until the pages have data. A free Render
   service sleeps after 15 minutes without visitors and needs about a minute to wake up. The
   site says so by itself, and the recorded runs work meanwhile.
2. Open **Retrieval** once: the first search loads the models and is slow, the next ones are not.
3. If the data looks used, run **Demo data** again, a few minutes earlier.

**Run the agents live in front of people.** Send a case from your terminal; the last line opens its
page, where the agents work step by step. The key is in Render under *Environment >
`PAINTOPS_API_KEY`*. Do not show it on the shared screen.

```powershell
$api = "https://<address>"; $h = @{ "X-PaintOps-Key" = "<the key>" }
$run = Invoke-RestMethod -Method Post -Headers $h "$api/api/scenarios/booth03_orange_peel"
Start-Process "https://<project>.vercel.app/#/investigations/$($run.investigation_id)"
```

It takes about 20 seconds or more and stops for a person. Then decide:

```powershell
$body = @{ decision = "approved"; reviewer = "Your name"; comment = "Approved in the demo" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Headers $h -ContentType "application/json" -Body $body "$api/api/investigations/$($run.investigation_id)/decision"
```

Photo events do not work this way: the vision model is not on Render, only in the daily job.

## Limits of the free plans (checked 2026-12-28)

- **Render:** 512 MB, a tenth of a CPU, 750 hours a month, no files kept. Measured under these
  limits: ready after 26 s, 333 MB at most, a first search of 16 s and later ones under 2 s. Render's CPUs
  are slower than the test PC, so expect more.
- **Neon:** 1 GB and 100 compute hours a month; it sleeps after 5 minutes. The demo uses about 13 MB.
  Do not keep the site awake with a ping service: that could use up both.
- **GitHub** stops the daily job of a public repository after 60 days without activity. Start it
  again under *Actions > Demo data*.

## If something is wrong

| What you see | Why |
|---|---|
| "API unreachable" for more than two minutes | Render > *Logs*. Usually `DATABASE_URL`, or `VITE_API_BASE` is missing or wrong on Vercel |
| Pages open but are empty | *Demo data* has not run, or used another database |
| `Demo data` fails at once | The secret `NEON_DATABASE_URL` is missing |
| Errors about prepared statements | The connection string is the pooled one (`-pooler`); use the direct one |
| The key leaked | Render > *Environment*: change `PAINTOPS_API_KEY`. The database password leaked: reset it in Neon, then update Render and the GitHub secret |
