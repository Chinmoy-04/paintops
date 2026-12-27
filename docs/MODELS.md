# The models, and how good they are

The vision model, the fine-tuned language model, and the evaluation of both. How they fit into a run:
[`docs/HOW_IT_WORKS.md`](HOW_IT_WORKS.md).

## Vision defect model

Events can carry a panel **image** instead of a `defect_type` (Phase 11). `vision/` holds
the whole pipeline:

- **Data:** `vision/generate.py` draws synthetic painted panels (base colour, lighting,
  highlight band, sensor noise) with one of the six defects or none, each from one seed,
  and writes reproducible train / validation / test splits (600 / 150 / 150 per class).
  The dataset is regenerated, not committed.
- **Model:** `vision/train.py` fine-tunes an ImageNet-pretrained MobileNetV3-Small on the
  GPU, fits a temperature on the validation split (calibration), measures the test split
  once and exports to ONNX (`vision/model/`, 4 MB). Measured on the test split (1,050
  images): **accuracy 0.985**, calibration error (ECE) 0.011 → 0.006 after temperature
  scaling; the full report with the confusion matrix is in
  [`vision/REPORT.md`](../vision/REPORT.md).
- **Serving:** the `vision` container (FastAPI + ONNX Runtime on the CPU, no PyTorch)
  answers `POST /classify` with the defect type, its confidence, every class probability
  and a **Grad-CAM heatmap**; `GET /sample` returns a synthetic image (the n8n line
  simulator posts these as image events).
- **In the graph:** `classify_defect` uses the model's answer when its confidence is at
  least `VISION_CONFIDENCE_THRESHOLD` (0.9: above it the model was right 99.3% of the time
  on the test split). Otherwise, or when the vision service is down, the run pauses in
  `label_image` (a LangGraph interrupt): the **human labelling queue**. A person's label
  goes on as confidence 1.0. An image with no defect ends in `record_no_defect`.
- **UI:** the control room uploads an image, shows recent images with optional heatmaps
  and labels unsure ones in place; the investigation shows the heatmap over
  the image and the class probabilities.

API: `GET /api/images` (`?status=needs_label` is the queue), `GET /api/images/{id}/image`,
`GET /api/images/{id}/heatmap`, `POST /api/investigations/{id}/label`. Retraining needs an
NVIDIA GPU and the CUDA build of PyTorch in its own venv (`vision/requirements-train.txt`);
stop vLLM first (`docker compose stop vllm`): the 8 GB card cannot hold both.

## Fine-tuning the local LLM

Phase 12 fine-tunes the agents' model (Qwen2.5-3B-Instruct) on PaintOps' own traces, with
QLoRA on the same 8 GB GPU, and serves the result next to the base model. `finetune/`:

- **Dataset:** `collect.py` sends synthetic events through the normal API in demo mode
  and approves the ones that pause, as the reviewer "dataset-collector (scripted)".
  `build_dataset.py` reads the stored investigations back through the API and rebuilds,
  for every specialist finding, the conversation the specialist had: the brief (event,
  recurrence, recalled memory), each tool call with its real result, and the finding as
  JSON. The targets are the demo-mode findings, written by the specialists' rules over the
  real tool results, so they never state a fact no tool returned. 1,844 examples from 550
  investigations, split by investigation (1,490 / 174 / 180), nothing near an evaluation
  case. 150 of the events (`--process-events`) land at BOOTH-05 while, or just before, a
  batch runs, because batch anomalies are otherwise rare (process positives 22 → 111).
  Half the briefs (fixed by hash) leave out the recalled memory lines: with all of
  them in, the first adapter learnt to copy the memory instead of reading the tools.
  What is in it and its limits: [`finetune/DATA_CARD.md`](../finetune/DATA_CARD.md).
- **Training:** `train.py` in the `finetune` container (PEFT + Transformers +
  bitsandbytes, CUDA 13): the base in 4-bit NF4, LoRA r=16 on every linear layer (0.96% of
  the weights), loss on the assistant's tokens only. In the training split, a specialist
  whose findings name a cause in less than 30% of its examples gets those examples repeated
  (`--min-positive`; environment x3, process x2: 1,649 training examples). 2 epochs took
  2 h 29 min with a peak of 4.0 GB; validation loss 0.957 → 0.0014. `--probe N` checks one
  step of N tokens fits before a long run.
- **Serving:** when `finetune/output/paintops-ft/adapter/` exists, vLLM loads it with
  `--enable-lora` and serves it as the model `paintops-ft` beside the AWQ base, in the
  same GPU memory. The adapter (120 MB) is not in git: rerun `train.py` to make it.
- **Where it is used:** the selected model runs the four specialists; the supervisor and
  the critic always use the base model (`get_chat_model(base=True)`), because the adapter
  was trained on specialist conversations only.
- **Model switch:** the sidebar picks the model for new runs (`GET /api/models`,
  `POST /api/models/default`); each run keeps the model it started with, resume included.
- **A/B:** an investigation's *What-if* tab re-runs the same event from just before
  the specialists on the other model and opens the side-by-side comparison (model and
  tool calls per specialist included).

The environment specialist also gained a tool, `compare_telemetry`, that returns the
last hour's mean, the baseline mean and the delta per metric. Its rule copies those
numbers, so a model trained on the rule copies them too instead of doing the arithmetic
(the previous adapter got the delta wrong in 8 of 20 held-out environment findings).

Measured on the held-out test split ([`finetune/HELDOUT.md`](../finetune/HELDOUT.md)) and
on the Phase 8 suite ([`evaluation/RESULTS.md`](../evaluation/RESULTS.md)):

| Held-out test split (180 specialist conversations) | base (AWQ) | fine-tuned |
|---|---|---|
| First turn calls a tool (valid name and JSON arguments) | 30% | 100% |
| Confidence error vs the reference (mean) | 0.37 | 0.06 |
| False alarm (reference < 0.5, model ≥ 0.5) | 100% | 13% |
| Missed signal (reference ≥ 0.5, model < 0.5) | 0% | 0% |
| Every number in the evidence found in the tool results | 95% | 93% |
| Seconds per example | 6.0 | 3.3 |

| Phase 8 suite, 36 valid cases, judged by the base model | base | fine-tuned | previous adapter | first adapter (all memory lines) |
|---|---|---|---|---|
| Every planned tool called | 94% | 100% | 100% | 100% |
| Runs that call no tool | 3 | 0 | 0 | 0 |
| Planted signal found | 93% | 96% | 67% | 0% |
| False alarm before the critic | 100% | 7% | 43% | 1% |
| False alarm after the critic | 1% | 1% | 4% | 0% |
| Severity in band / SOP hit | 100% / 92% | 97% / 100% | 97% / 100% | 94% / 100% |
| Judge groundedness (mean) | 0.64 | 0.84 | 0.56 | 0.84 |
| Findings with no factual claim (left out of the mean) | 0 | 33 | 25 | 43 |
| Seconds per case (mean / max) | 15.3 / 23.4 | 11.2 / 20.5 | 7.4 / 22.5 | 6.0 / 14.2 |

The fine-tuned model now beats the base on the suite: it always calls its tools, finds
more of the planted signals (26 of 27 vs 25), rarely overstates before the critic, and its
findings are better grounded. By specialist, judge groundedness base → fine-tuned:
environment 0.96 → 0.99, equipment 0.63 → 0.85, history 0.53 → 0.75, process 0.48 → 0.76.
Three things to keep in mind:

- 33 of its findings make no factual claim ("no change at BOOTH-07"), as the rules'
  quiet findings do (demo mode: 27). The judge's mean leaves them out, which is also how
  the first adapter scored 0.84 while finding nothing. Here the signals are found too.
- The critic still sends back 36 cases: it runs on the base model, which asks for a second
  round in every case, so the run is only a third faster than the base, not twice.
- On the held-out split the history specialist's numbers are found in its tools in 77%
  of findings (previous adapter 100%): it sometimes writes a count the history tool did
  not return.

Both runs are in Langfuse, tagged `model:<name>`. The base column is a new run: the
compare tool changed the base's environment results too (signal 7 → 8 of 8).

```bash
docker compose stop vllm                                   # the GPU holds one of them
docker compose --profile finetune run --rm finetune python -m finetune.train
docker compose --profile gpu up -d vllm                    # now also serves paintops-ft
.\.venv\Scripts\python.exe -m finetune.heldout
.\.venv\Scripts\python.exe evaluation\evaluate.py --mode llm --judge --model paintops-ft
```

## Evaluation

The evaluation runs the **real graph**, not a copy of its rules. Each of the 40 labelled cases in [`evaluation/test_cases.json`](../evaluation/test_cases.json) gets a fresh database with the seeded plant (plus any extra history the case needs), then its event runs through the compiled graph up to its first stop: paused for review, monitored, or rejected as invalid. Nobody approves anything.

```bash
.\.venv\Scripts\python.exe evaluation\evaluate.py --mode demo   # scripted model, no GPU
.\.venv\Scripts\python.exe evaluation\evaluate.py --mode llm    # the model at LLM_BASE_URL (start vLLM first)
.\.venv\Scripts\python.exe evaluation\evaluate.py --mode llm --judge   # plus the LLM judge
```

Each mode writes `evaluation/results/<mode>.json` (summary and every case) and rewrites [`evaluation/RESULTS.md`](../evaluation/RESULTS.md) with one column per mode, so the two are reported side by side but never mixed. It measures route accuracy, severity band, the specialist plan, SOP retrieval, whether each specialist called its tools, whether it found the problem planted in the seed data (and did not raise one where none is planted), findings that name an id no tool returned, ticket drafts, and that no ticket exists without approval.

**LLM judge** (`--judge`, [`evaluation/judge.py`](../evaluation/judge.py)): code can check that a finding names only ids a tool returned, but not that "the nozzle was cleaned 12 days ago" is what the tool said. The judge model splits each finding into claims and copies, for each, 1 to 3 short pieces of the tool results that support it. Code then checks every claim: each quote must be found in the tool results (all its numbers, and most of its words), the quotes must share a word with the claim, and every number in the claim must be in the tool results or follow from the quoted numbers by a difference, sum, ratio or percent change ("humidity up 20.16%" is 70.32 - 50.16; code does the arithmetic, not the model; the same key's value in another tool result also counts). Conclusions ("no anomaly found") and advice are left out: no tool result states them. The score is the share of claims accepted. Asked for a plain 0-1 score instead, the local 3B model gave 1.0 to a finding that invented a robot-arm fault.

**Retrieval evaluation** ([`evaluation/retrieval.py`](../evaluation/retrieval.py), cases in `retrieval_cases.json`) writes [`evaluation/RETRIEVAL.md`](../evaluation/RETRIEVAL.md): recall@3/5, MRR, citation accuracy and context recall with one technique added per row, and `graph_lookup` against plain retrieval on multi-hop questions. Vectors on the raw query (Phases 1-8) gave MRR 0.61 and recall@5 60%; the full pipeline gives 0.95 and 92%. On agent-style queries MRR went from 0.08 to 1.00. On 8 multi-hop cases `graph_lookup` finds 100% of the linked incidents, plain retrieval 62.5%. `evaluate.py` also reports citations removed by the check and missing document ids named in findings. With the real model the expected SOP now comes back in 86% of the graph evaluation's cases (47% in Phase 7).

With the Langfuse keys set, every case is traced (environment `evaluation`, one session per run) and its checks and judge scores are attached to its trace as Langfuse scores.

Read the LLM column, not the demo one: in demo mode the tool calls are scripted and the findings come from the same rules the labels were checked against, so it mainly proves the graph's wiring. Limitations: synthetic data and labels, the evaluation takes the defect type from the event, not from the vision model, the signal check matches keywords, and scores do not imply production readiness.
