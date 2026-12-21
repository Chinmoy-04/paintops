"""QLoRA fine-tune of the Phase 5 model family on the specialist dataset (Phase 12).

Runs in the `finetune` container (GPU). Stop vLLM first: the 8 GB GPU holds one of them.

    docker compose stop vllm
    docker compose --profile finetune run --rm finetune python -m finetune.train
    docker compose --profile finetune run --rm finetune python -m finetune.train --probe 6144

QLoRA in one sentence: the base model's weights are loaded frozen in 4 bits (NF4), and
only small low-rank matrices (LoRA, rank r) added beside its linear layers are trained,
in bf16. The result is an adapter of a few tens of MB, not a new model.

Two memory savers matter on 8 GB:
- gradient checkpointing: activations are recomputed in the backward pass, not kept;
- the loss is computed only where there are labels (the assistant's turns). Qwen's
  vocabulary has 151,936 entries, so full logits for a 6,000-token example would take
  3.6 GB in fp32 on their own; the assistant's turns are a few hundred tokens.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import time
from pathlib import Path
from typing import Any

import torch
from torch.nn import functional as F

HERE = Path(__file__).resolve().parent
DATA_DIR = HERE / "data"
OUT_DIR = HERE / "output"
DEFAULT_BASE = "Qwen/Qwen2.5-3B-Instruct"
IGNORE = -100


# --------------------------------------------------------------------------- data


def render(tokenizer: Any, messages: list[dict[str, Any]], tools: list[dict[str, Any]], *, prompt: bool) -> list[int]:
    """Token ids of the conversation in the model's own chat format (the one vLLM uses)."""
    ids = tokenizer.apply_chat_template(messages, tools=tools, tokenize=True, add_generation_prompt=prompt)
    if isinstance(ids, dict) or hasattr(ids, "input_ids"):  # transformers 5 returns a BatchEncoding
        ids = ids["input_ids"]
    return list(ids)


def encode(tokenizer: Any, example: dict[str, Any]) -> dict[str, list[int]]:
    """input_ids and labels; labels are IGNORE everywhere except the assistant's turns.

    Each assistant turn is found by rendering the conversation up to it twice: with the
    "assistant, your turn" prompt (where its tokens start) and with the turn included
    (where they end). Training only on those tokens teaches the model what to say, not to
    predict the system prompt, the event or the tool results.
    """
    messages, tools = example["messages"], example["tools"]
    full = render(tokenizer, messages, tools, prompt=False)
    labels = [IGNORE] * len(full)
    for i, message in enumerate(messages):
        if message["role"] != "assistant":
            continue
        prefix = render(tokenizer, messages[:i], tools, prompt=True)
        start, end = len(prefix), len(render(tokenizer, messages[: i + 1], tools, prompt=False))
        if full[:start] != prefix:
            raise ValueError("chat template is not prefix-stable; the label mask would be wrong")
        labels[start:end] = full[start:end]
    return {"input_ids": full, "labels": labels}


def balance(rows: list[dict[str, Any]], min_positive: float) -> list[dict[str, Any]]:
    """Repeat the findings with a cause (confidence >= 0.5) of any specialist where they
    are fewer than `min_positive` of its examples, so "nothing found" is not the habit."""
    out: list[dict[str, Any]] = []
    for name in sorted({r["meta"]["specialist"] for r in rows}):
        mine = [r for r in rows if r["meta"]["specialist"] == name]
        pos = [r for r in mine if json.loads(r["messages"][-1]["content"])["confidence"] >= 0.5]
        repeat = 1
        while pos and (len(pos) * repeat) / (len(mine) + len(pos) * (repeat - 1)) < min_positive and repeat < 4:
            repeat += 1
        out += mine + pos * (repeat - 1)
        print(f"{name}: {len(pos)} of {len(mine)} with a cause, repeated x{repeat}")
    return out


def load_split(
    tokenizer: Any, name: str, max_len: int, limit: int = 0, min_positive: float = 0.0
) -> tuple[list[dict[str, list[int]]], int]:
    """Encoded examples of one split, and how many were dropped for being too long."""
    rows = [json.loads(line) for line in (DATA_DIR / f"{name}.jsonl").read_text(encoding="utf-8").splitlines() if line]
    rows = rows[:limit] if limit else rows
    rows = balance(rows, min_positive) if min_positive else rows
    encoded = [encode(tokenizer, row) for row in rows]
    kept = [e for e in encoded if len(e["input_ids"]) <= max_len]
    return kept, len(encoded) - len(kept)


# -------------------------------------------------------------------------- model


def load_model(base: str, rank: int) -> tuple[Any, Any]:
    from peft import LoraConfig, get_peft_model
    from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig

    tokenizer = AutoTokenizer.from_pretrained(base)
    model = AutoModelForCausalLM.from_pretrained(
        base,
        quantization_config=BitsAndBytesConfig(
            load_in_4bit=True,
            bnb_4bit_quant_type="nf4",
            bnb_4bit_use_double_quant=True,
            bnb_4bit_compute_dtype=torch.bfloat16,
        ),
        dtype=torch.bfloat16,
        device_map={"": 0},
    )
    model.config.use_cache = False
    # Gradient checkpointing needs a tensor that requires grad at the input, even though
    # the (frozen) embedding itself does not; this hook makes the embedding output one.
    model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
    model.enable_input_require_grads()
    config = LoraConfig(
        r=rank,
        lora_alpha=2 * rank,
        lora_dropout=0.05,
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
        task_type="CAUSAL_LM",
    )
    return get_peft_model(model, config), tokenizer


def masked_loss(model: Any, input_ids: torch.Tensor, labels: torch.Tensor) -> torch.Tensor:
    """Next-token loss over labelled positions only, without full-vocabulary logits."""
    causal_lm = model.get_base_model()
    hidden = causal_lm.model(input_ids=input_ids).last_hidden_state  # (1, T, H)
    # Position t predicts token t+1.
    targets = labels[:, 1:]
    keep = targets != IGNORE
    logits = causal_lm.lm_head(hidden[:, :-1][keep]).float()
    return F.cross_entropy(logits, targets[keep])


# ---------------------------------------------------------------------- training


def train(args: argparse.Namespace) -> None:
    torch.manual_seed(args.seed)
    model, tokenizer = load_model(args.base, args.rank)
    model.print_trainable_parameters()
    train_rows, train_dropped = load_split(tokenizer, "train", args.max_len, args.limit, args.min_positive)
    val_rows, val_dropped = load_split(tokenizer, "val", args.max_len, args.limit)
    lengths = sorted(len(r["input_ids"]) for r in train_rows)
    print(f"train tokens per example: median {lengths[len(lengths) // 2]}, max {lengths[-1]}; "
          f"labelled per example: median {sorted(sum(t != IGNORE for t in r['labels']) for r in train_rows)[len(lengths) // 2]}")
    print(f"train {len(train_rows)} (dropped {train_dropped} > {args.max_len} tokens), val {len(val_rows)} (dropped {val_dropped})")

    optimizer = torch.optim.AdamW([p for p in model.parameters() if p.requires_grad], lr=args.lr, weight_decay=0.0)
    steps = math.ceil(len(train_rows) * args.epochs / args.accum)
    warmup = max(1, steps // 20)

    def lr_at(step: int) -> float:  # linear warm-up, then cosine down to 10%
        if step < warmup:
            return (step + 1) / warmup
        return 0.1 + 0.9 * 0.5 * (1 + math.cos(math.pi * (step - warmup) / max(1, steps - warmup)))

    scheduler = torch.optim.lr_scheduler.LambdaLR(optimizer, lr_at)
    run_dir = OUT_DIR / args.run
    run_dir.mkdir(parents=True, exist_ok=True)
    history: list[dict[str, Any]] = []

    def evaluate() -> float:
        model.eval()
        total = 0.0
        with torch.no_grad():
            for row in val_rows:
                ids = torch.tensor([row["input_ids"]], device="cuda")
                lab = torch.tensor([row["labels"]], device="cuda")
                total += masked_loss(model, ids, lab).item()
        model.train()
        return total / max(1, len(val_rows))

    print(f"{steps} optimiser steps, warm-up {warmup}; val loss before training {evaluate():.4f}")
    started = time.time()
    generator = torch.Generator().manual_seed(args.seed)
    step = 0
    model.train()
    for epoch in range(args.epochs):
        order = torch.randperm(len(train_rows), generator=generator).tolist()
        running = 0.0
        for n, index in enumerate(order, start=1):
            row = train_rows[index]
            ids = torch.tensor([row["input_ids"]], device="cuda")
            lab = torch.tensor([row["labels"]], device="cuda")
            loss = masked_loss(model, ids, lab) / args.accum
            loss.backward()
            running += loss.item()
            if n % args.accum == 0 or n == len(order):
                torch.nn.utils.clip_grad_norm_([p for p in model.parameters() if p.requires_grad], 1.0)
                optimizer.step()
                scheduler.step()
                optimizer.zero_grad(set_to_none=True)
                step += 1
                if step % 10 == 0:
                    print(f"epoch {epoch + 1} step {step}/{steps} loss {running * args.accum / min(n, args.accum * 10):.4f}"
                          f" lr {scheduler.get_last_lr()[0]:.2e} {time.time() - started:.0f}s", flush=True)
                if step % 10 == 0:
                    running = 0.0
        val = evaluate()
        history.append({"epoch": epoch + 1, "val_loss": round(val, 4), "seconds": round(time.time() - started)})
        print(f"epoch {epoch + 1} val loss {val:.4f}", flush=True)

    adapter_dir = run_dir / "adapter"
    model.save_pretrained(adapter_dir)
    tokenizer.save_pretrained(adapter_dir)
    summary = {
        "base_model": args.base,
        "rank": args.rank,
        "lr": args.lr,
        "epochs": args.epochs,
        "grad_accum": args.accum,
        "max_len": args.max_len,
        "train_examples": len(train_rows),
        "min_positive": args.min_positive,
        "val_examples": len(val_rows),
        "dropped_too_long": train_dropped + val_dropped,
        "history": history,
        "peak_gpu_gb": round(torch.cuda.max_memory_allocated() / 2**30, 2),
        "seconds": round(time.time() - started),
    }
    (run_dir / "metrics.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2))


def probe(args: argparse.Namespace) -> None:
    """Does one training step of an `args.probe`-token example fit? Prints peak memory."""
    model, _ = load_model(args.base, args.rank)
    model.train()
    optimizer = torch.optim.AdamW([p for p in model.parameters() if p.requires_grad], lr=1e-4)
    loaded = torch.cuda.max_memory_allocated() / 2**30
    ids = torch.randint(0, 150000, (1, args.probe), device="cuda")
    labels = torch.full_like(ids, IGNORE)
    labels[:, -600:] = ids[:, -600:]  # a few hundred labelled tokens, like a real example
    for _ in range(2):
        loss = masked_loss(model, ids, labels)
        loss.backward()
        optimizer.step()
        optimizer.zero_grad(set_to_none=True)
    free, total = torch.cuda.mem_get_info()
    print(json.dumps({
        "base": args.base,
        "tokens": args.probe,
        "after_load_gb": round(loaded, 2),
        "peak_allocated_gb": round(torch.cuda.max_memory_allocated() / 2**30, 2),
        "peak_reserved_gb": round(torch.cuda.max_memory_reserved() / 2**30, 2),
        "gpu_total_gb": round(total / 2**30, 2),
        "gpu_free_now_gb": round(free / 2**30, 2),
    }, indent=2))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--base", default=os.environ.get("FINETUNE_BASE", DEFAULT_BASE))
    parser.add_argument("--run", default="paintops-ft")
    parser.add_argument("--rank", type=int, default=16)
    parser.add_argument("--lr", type=float, default=2e-4)
    parser.add_argument("--epochs", type=int, default=2)
    parser.add_argument("--accum", type=int, default=8, help="examples per optimiser step")
    parser.add_argument("--max-len", type=int, default=6144)
    parser.add_argument("--seed", type=int, default=12)
    parser.add_argument("--min-positive", type=float, default=0.3,
                        help="repeat a specialist's findings with a cause up to this share of its examples (0: off)")
    parser.add_argument("--limit", type=int, default=0, help="use only the first N examples of each split (smoke test)")
    parser.add_argument("--probe", type=int, default=0, help="only check that one step of this many tokens fits")
    args = parser.parse_args()
    probe(args) if args.probe else train(args)


if __name__ == "__main__":
    main()
