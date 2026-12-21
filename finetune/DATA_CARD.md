# Data card: PaintOps specialist fine-tuning set (Phase 12)

**Files:** `finetune/data/train.jsonl`, `val.jsonl`, `test.jsonl` (one chat example per
line), `stats.json` (the counts below, written by the builder).
**Built by:** `python -m finetune.collect` (runs the events), then
`python -m finetune.build_dataset` (reads the stored investigations through the API).
**SYNTHETIC DATA ONLY.** Every event, reading, batch, SOP and finding comes from the seeded
demo plant. Nothing here describes a real paint shop, and a model trained on it knows
nothing about one.

## What one example is

One specialist's whole turn in an investigation, exactly as the specialist saw it, in
OpenAI chat format with the tool definitions:

| Turn | Content |
|---|---|
| system | the specialist's system prompt (`app/graph/specialists/<name>.py`) |
| user | the brief: the event, the recurrence count, lines recalled from long-term memory |
| assistant / tool | one tool call and its real result, per round (2 or 3 rounds) |
| assistant | "Finished gathering evidence." |
| user | the finding request (`FINDING_REQUEST` in `base.py`) |
| assistant | the finding as JSON: `hypothesis`, `confidence`, `evidence` |

Only the assistant turns are trained on (the tool calls, the short closing line and the
JSON). The tool results, the brief and the prompts are context.

## Where the targets come from (agreed in the Phase 12 chat)

- **Demo-mode runs.** The tool calls are each specialist's full tool set, and the finding
  is written by the specialist's rules (`assess`) over the real tool results. So the
  hypothesis, confidence and evidence never state a fact no tool returned, and a check
  that found nothing gets a low confidence. The fine-tuned model is taught to call its
  tools and write findings the way the rules do: in effect, the rules are distilled into
  the model. It is not taught anything the rules do not know.
- **Approved or monitored investigations only.** 140 of the collected runs paused for
  review. They were approved through the normal decision endpoint by the reviewer
  **"dataset-collector (scripted)"**, not by a person. The approvals were scripted only to
  collect this synthetic set. Everywhere else in PaintOps a person approves every ticket.
  The other 410 ended as `monitored` (no ticket needed).

## Filters

A finding is kept only if: its provider is `demo_scripted` (or `a2a:demo_scripted` for
the equipment specialist over A2A); its status is `ok`; the critic did not lower it or
send it back; and the specialist called every one of its tools. Investigations within
30 minutes of an evaluation case at the same booth are left out, so the Phase 8
evaluation suite stays unseen (the collector already plans its events away from them, so
this build skipped none). Image events that wait for a label or show no
defect have no findings and do not appear.

## Counts

| | Train | Validation | Test | Total |
|---|---|---|---|---|
| Investigations | 443 | 52 | 55 | 550 |
| Examples | 1,490 | 174 | 180 | 1,844 |

Splits are by investigation (all the specialists of one event go to the same split), by
a hash of the event id. The test split is used only by `finetune/heldout.py`.

| Specialist | Examples | Reference confidence >= 0.5 |
|---|---|---|
| environment | 264 | 38 |
| equipment | 484 | 331 |
| history | 546 | 448 |
| process | 550 | 111 |

Defects: orange peel 427, dust inclusion 363, fisheye craters 341, runs/sags 263, uneven
coverage 252, colour mismatch 198. Every booth appears (86 to 233 examples each, BOOTH-05
648 because of the process events below). 929 examples keep the lines recalled from
long-term memory in their brief; the other 915 have them removed (see "Memory lines"
below). No evidence list had to be cut to the 8-line limit. Lengths in Qwen2.5 tokens:
median 2,158, max 3,866 (train).

## Process events and repetition (changed after the second training run)

In the 400 normal events only 22 process findings named a cause, and the second adapter
missed both process signals in its held-out split. So `collect.py --process-events 150`
adds 150 events at BOOTH-05 timed to the seeded batches: two thirds while a batch runs, one
third in the 6 h before it starts (the first 400 events are the same as before). Process
findings with a cause: 22 → 111. During training (`train.py --min-positive 0.3`) a
specialist whose examples name a cause less than 30% of the time has those examples
repeated, at most 4 times, in the training split only: environment x3, process x2,
1,490 → 1,649 training examples. Validation and test are not changed.

## The environment comparison tool (changed after the second training run)

The environment specialist used to receive the readings and the baseline and work out the
delta itself; the rule did the arithmetic in Python, and the second adapter got it wrong
in 8 of 20 held-out findings. The specialist now also calls `compare_telemetry`, which
returns the last hour's mean, the baseline mean and the delta per metric, and the rule
copies those numbers. Every number in the 242 environment targets with a delta now appears
in a tool result.

## Memory lines (changed after the first training run)

In the first version every brief carried memory lines, and recalled past cases at the
same booth usually name the same cause as the reference. The first adapter learned that
shortcut: on 24 held-out examples with a signal it kept 23 with the memory lines and only
9 once they were removed, with the same tool results; on the Phase 8 suite (no memory in
a fresh plant) it found 0% of the planted signals. Now each example keeps or loses its
memory lines by a hash of investigation and specialist. This changes no label: the
reference finding comes from the tool results alone.

## Known limits

- **One plant, one seed.** The evaluation cases use the same seeded plant, at other times.
  Tool results for the same booth are similar across times, so a held-out score is
  optimistic about anything outside this plant.
- **History is skewed.** The collector sends bursts and accumulates events, so the history
  specialist sees recurrences in 75% of its examples, more than in normal use.
- **Process signals come from one place.** All 111 process findings with a cause are at
  BOOTH-05, from the seeded off-spec batch (viscosity 19.5 s) and its neighbours. The
  model has seen no batch anomaly at any other booth.
- **Repetition copies examples.** The repeated environment and process positives are the
  same conversations two or three times, not new ones.
- **The targets are the rules' wording.** The fine-tuned model writes templated
  hypotheses ("Possible environmental contribution at BOOTH-03: ...") because the rules do.
- **Fixed tool order.** Every example calls one tool per turn, in the scripted order. The
  model may still call several at once (vLLM accepts that).
- **The A2A equipment agent** has its own prompt (`agents/equipment_maf/`); the equipment
  examples use the local specialist's prompt, which is what `EQUIPMENT_MODE=local` and the
  evaluation use.
