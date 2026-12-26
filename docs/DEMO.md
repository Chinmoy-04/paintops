# PaintOps demo script (v3.0)

Two versions: a **3-minute script** (the recorded demo follows it) and a **longer
walkthrough** for questions and details.

> Say early and often: **everything is synthetic**. The plant, defects, SOPs and tickets
> are invented, and PaintOps never touches real equipment. A person approves every ticket.

## The 3-minute script

Prepare as in *Before you start*, then have these ready: the Control room, the
Mailpit inbox, and a finished investigation's trace in Langfuse. With a GPU, start the
real model (part 7) and pick `paintops-ft` in the sidebar.

| Time | Show | Say |
|---|---|---|
| 0:00 | Control room: the nine booths | "This is a paint shop: three lines, nine booths. All of it is synthetic. A camera flags defects all day. One is noise. The same one coming back in Booth 3 is not." |
| 0:20 | **Demo**: *Orange peel*, **Start the investigation**; the booth turns to X-ray | "PaintOps does the first hour of looking things up. These agents work at the same time: the booth's air, its maintenance, the paint batch and procedures, and what happened before." |
| 0:50 | *What the specialists found* | "Humidity is up 20 points and nozzle cleaning is overdue. Each finding lists the tools it used." |
| 1:05 | *Look inside the run*, **Agents** | "A critic checks every claim against those tools and can send an agent back once. Then plain Python decides if this needs action. The model has no say in that." |
| 1:20 | *Your decision*: name, comment, **Revise**, then **Approve** | "Here it stops. Nothing happens until a person decides. I ask for a change, I get a new draft, I approve, and exactly one ticket exists." |
| 1:50 | Mailpit | "The emails went out by themselves, through n8n." |
| 2:00 | Control room, **Panel photos**: an unsure image, then label it | "Images work too. This panel is clean, but the model thinks it might be dust. It is only 67% sure, so it asks. I overrule it." |
| 2:20 | Start *Orange peel* again, *Look inside the run*, **Agents** | "The same defect again. Now it remembers the last case, and what I said about it." |
| 2:35 | Langfuse trace, then Grafana | "Every step, tool call and token of every run can be traced and measured." |
| 2:50 | Control room | "Forty test cases, forty routed correctly, and never a ticket without a person. That is PaintOps." |

The unsure image: `curl "http://localhost:8002/sample?defect=no_defect&seed=33"` returns it
as base64 in `image`; send it to `POST /api/events` in place of `defect_type`.
`scripts/run_shift.py` does this and everything else above without the browser.

# The longer walkthrough

10 to 12 minutes, on the Docker stack in demo mode, so it needs no GPU; part 7 is optional
and uses the real model.

## Before you start (5 minutes, not in front of the audience)

1. Start from **empty data** and wait about a minute for n8n:
   ```bash
   docker compose down -v        # deletes all stored data: investigations, tickets, mail
   docker compose up -d --build
   docker compose logs -f n8n   # wait for "[paintops-n8n] PaintOps workflows imported", then Ctrl+C
   ```
   Why empty: every scenario event is timed at the same moment of the seeded window, so
   each earlier run counts as a recurrence. After a few rehearsals even the "minor" scenario
   counts 5 in the hour and goes to review instead of monitor.
2. Open four browser tabs:
   - Control room: http://localhost:8080/#/control (the address without `#/control` opens Home, the project's story)
   - Mailpit: http://localhost:8025
   - n8n: http://localhost:5678
   - API docs: http://localhost:8000/docs

## 1. The problem (1 minute): Control room

- A paint shop: 1 plant, 3 lines, 9 booths (primer → base → clear). A camera flags
  defects such as orange peel or fisheye craters.
- One defect is usually noise. A defect that keeps coming back in one booth needs
  someone to investigate: the booth's air, its equipment, the paint batch, the SOPs.
- PaintOps does that first investigation with agents, then **asks a person**.
- Point at the plant: only booths that need a look are marked. Choose Booth 7 and **Go into the booth**; **Plan** shows the same as a flat map.

## 2. A real problem: orange peel in BOOTH-03 (3 minutes)

1. Open **Demo**, keep *Orange peel* and click **Start the investigation**. The camera flies into
   the booth and the investigation opens by itself.
2. Watch the progress line and the evidence arrive. The steps behind it (*Look inside the run*): Intake → Triage (it counts recent orange peel in this
   booth: 3 in the last hour on fresh data) → Plan → the specialists run **in
   parallel** → Synthesise → Route.
3. Click each specialist to show its **tool calls** and **finding**:
   - *environment*: humidity up about 20 points and airflow down against the booth's
     own baseline;
   - *equipment*: spray nozzle cleaning overdue, and orange peel concentrated here;
   - *process*: the SOPs it retrieved (SOP-PAINT-001 surface defects, SOP-PAINT-002
     orange peel) and a batch that is in its normal band.
4. Show the routing rule: **action required** because the same defect recurred 3 times
   in an hour. That rule is plain Python; the model cannot change it.
5. The run stops at **human review** with a ticket draft that cites the SOPs.

## 3. The human decides (2 minutes)

1. In Mailpit, show the **"approval needed"** email that n8n sent to the reviewers
   (it arrives within 30 seconds).
2. Back in the investigation, type a **Reviewer** name and a **Comment** (e.g. "add a
   humidity check to the actions"), then click **Revise**. The draft comes back titled
   "(rev 1)". Two revisions at most.
3. Click **Approve**. Exactly one ticket is created; open **Tickets** to show it.
4. In Mailpit, show the **"ticket created"** email.
5. Click **Watch it again** to replay the run: every step is stored.

## 4. Not every defect is a problem (1 minute)

- Start **booth08_minor** (one low-confidence run/sag on a healthy booth). It ends in
  **monitor**: recorded, no ticket, nobody disturbed.
- Optional: **line02_fisheye** shows the *process* agent finding a new low-viscosity
  paint batch on BOOTH-05; **booth07_dust** shows an overdue filter.

## 5. Automation around it: n8n (1–2 minutes)

- In the n8n editor, show the five workflows: event ingestion, notifications to
  Mailpit, approval escalation (an email when a draft waits more than 30 min), the line
  simulator (off by default; turn it on for a busy floor), and the error workflow.
- Send an event through the webhook (the key is checked by n8n, then by the API):
  ```bash
  curl -X POST http://localhost:5678/webhook/paintops-event -H "Content-Type: application/json" -H "X-PaintOps-Key: paintops-dev-key" -d "{\"event_id\":\"QC-DEMO-N8N-1\",\"timestamp\":\"2026-10-30T11:50:00Z\",\"plant_id\":\"PLANT-01\",\"production_line\":\"PAINT-LINE-01\",\"booth_id\":\"BOOTH-01\",\"body_id\":\"CAR-DEMO-1\",\"defect_type\":\"dust_inclusion\",\"model_confidence\":0.7,\"telemetry\":{}}"
  ```
  It answers 202, and the investigation appears in the Control room feed. Sending it
  again answers 200 with the same investigation: events are idempotent.

## 6. How good is it? The evaluation (1 minute)

- Open [`evaluation/RESULTS.md`](../evaluation/RESULTS.md): 40 labelled cases run
  through the real graph, demo and LLM modes side by side.
- The point to make: routing is perfect in every column **because the model is not allowed
  to route**. What the model changes is the investigation. The base 3B model raised a false
  alarm in every quiet case before the critic; fine-tuned on the project's own traces it
  does so in 7%, and finds 96% of the planted problems (base: 93%).

## 7. Optional: the real model (needs the NVIDIA GPU, 3–4 minutes)

```bash
docker compose --profile gpu up -d vllm
curl localhost:8001/v1/models          # repeat until it lists Qwen/Qwen2.5-3B-Instruct-AWQ
DEMO_MODE=false docker compose --profile gpu up -d api
```

(In PowerShell, set the variable first: `$env:DEMO_MODE="false"`.) Run
**booth03_orange_peel** again: the specialists' tool calls and findings now come from
the model on the GPU (a run takes about 15 seconds), and *Look inside the run*, **Findings** names the
model under "Analysis provider". If the fine-tuned adapter exists, pick `paintops-ft` in
the sidebar first. Afterwards: `docker compose up -d api` (back to demo mode) and
`docker compose stop vllm` to free the GPU.

## Questions people ask

- **Can the AI create a ticket on its own?** No. Routing is Python, and the graph stops at
  an `interrupt()` until a person approves.
- **What if an agent fails?** Its finding says so (`failed`), the others still report,
  and the ticket draft lists the missing check.
- **Is this real plant data?** No, all synthetic (`app/database/seed.py`).
