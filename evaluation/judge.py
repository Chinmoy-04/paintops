"""LLM judge (Phase 8): is a finding's hypothesis grounded in the tool results it cites?

The deterministic checks in `evaluate.py` catch what code can catch: a wrong route, a
missing tool call, an identifier no tool returned. They cannot tell whether "the nozzle
was cleaned 12 days ago" is what the specialist's tools actually returned. The judge can.

How it scores, in two steps:
1. The model splits the finding (hypothesis and evidence) into short factual claims and,
   for each, copies 1 to 3 short pieces of the tool results that support it, or "NONE".
2. Code checks each claim (`supported`). A quote is *found* if it is short (a specific
   fact, not a whole result), every number in it is a number of the tool results, and
   most (75%) of its words are words of the tool results (models reword JSON keys and add
   a word or two). A claim counts as supported only if
   - at least one of its quotes is found,
   - the claim and its found quotes share at least one content word, and
   - every number in the claim is in the tool results, or equals (within the claim's
     rounding) a number in its found quotes or a calculation from two of them:
     difference, sum, ratio, percent change. "Humidity up 20.16%" is 70.32 - 50.16;
     code does that arithmetic, not the model. A quoted key's value in the other tool
     results counts as an operand too: the window and the baseline share keys, and the
     model often quotes the right key from the wrong result.
   Conclusions and advice ("No batch anomaly found", "Follow the SOP checks") state no
   fact a tool returned; they are left out of the score (`is_conclusion`), and a finding
   with nothing else gets no score. Score = supported claims / factual claims, 0 to 1.

Why not just ask for a score? We tried (2026-12-18): the local 3B model gave 1.0 to a
finding that invented a robot-arm fault and 40 defects, explaining that "the tool
results show" them. Asked for quotes it still tries, but the checks in step 2 catch
it. The judge is the model at LLM_BASE_URL (the one the agents use), at temperature 0.
"""

from __future__ import annotations

import json
import re
from itertools import permutations
from typing import Any

from pydantic import BaseModel, Field, ValidationError, field_validator

# Tool results can be long (telemetry windows); each is cut to this many characters.
RESULT_CHARS = 1500
# A quote shorter than this (after normalising) proves nothing: "5" is in every result;
# one longer than MAX is a whole result pasted in, which "supports" anything.
MIN_QUOTE_CHARS = 6
MAX_QUOTE_CHARS = 120
# A quote is found if at least this share of its words are words of the tool results.
QUOTE_WORDS_FOUND = 0.75
# A free-standing number, sign included; the 03 in BOOTH-03 and the 30 in 2026-10-30 are
# parts of identifiers, not numbers.
NUMBER = re.compile(r"(?<![\w.-])-?\d+(?:\.\d+)?(?![\w-])")
# A claim that opens like this is a conclusion or advice, not a fact to quote.
CONCLUSION = re.compile(r"(?i)(no|not|nothing|none|follow|check|review|escalate|consider)\b")
STOPWORDS = {"that", "with", "from", "this", "were", "have", "been", "than", "last", "over", "into", "booth", "days", "hours"}

SYSTEM = (
    "You check findings written by an AI investigator of a SYNTHETIC paint shop against the exact "
    "tool results the investigator saw. Be strict: a claim is supported only if the tool results "
    "state it. Reply with ONLY a JSON object."
)

INSTRUCTIONS = (
    "Split the hypothesis and evidence above into short factual claims (at most 8). A claim is a fact "
    "the tool results state: a value, a change, a date, a name. Leave out conclusions (no anomaly found, "
    "nothing overdue), advice (follow the SOP checks) and hedges (possible contribution). For each claim, "
    "copy 1 to 3 short pieces of the TOOL RESULTS (not of the evidence) that support it (each a key and "
    "its value, at most 100 characters), with names and numbers exactly as written there. One fact per "
    "claim: a claim with an unsupported part is unsupported. If a number in the claim is "
    "calculated (a difference, sum, ratio or percent change), quote each number it comes from. "
    'Write ["NONE"] if the tool results do not state the claim.\n'
    "Do not put double quotes inside a quote: write humidity_pct mean: 50.16.\n"
    'Example: "Pump P-1 pressure up 2.5 bar and its seal leaked" is two claims: '
    '{"claim": "Pump P-1 pressure up 2.5 bar", "quotes": ["pressure_bar last_hour_mean: 7.5", '
    '"pressure_bar mean: 5.0"]} (2.5 = 7.5 - 5.0, so both numbers are quoted) and '
    '{"claim": "Pump P-1 seal leaked", "quotes": ["NONE"]} (the tool results do not say it).\n'
    'Reply with JSON: {"claims": [{"claim": "<claim>", "quotes": ["<short text from the tool results>"]}]}'
)


class Claim(BaseModel):
    claim: str = Field(min_length=1, max_length=400)
    # The prompt asks for 1 to 3; the 3B model sometimes lists more. Every one must be found.
    quotes: list[str] = Field(min_length=1, max_length=8)

    @field_validator("quotes", mode="before")
    @classmethod
    def _one_quote_is_a_list(cls, value: Any) -> Any:
        return [value] if isinstance(value, str) else value


class Claims(BaseModel):
    claims: list[Claim] = Field(min_length=1, max_length=8)

    @field_validator("claims", mode="before")
    @classmethod
    def _first_eight(cls, value: Any) -> Any:
        # A 9th claim is the model ignoring "at most 8", not a reason to lose the verdict.
        return value[:8] if isinstance(value, list) else value


def _cut(value: Any) -> str:
    # Without its double quotes: a model that copies a quote from JSON copies the quotes
    # too, and its own JSON reply breaks. The checks normalise punctuation away anyway.
    text = json.dumps(value, default=str).replace('"', "")
    return text if len(text) <= RESULT_CHARS else text[:RESULT_CHARS] + " …(cut)"


def _normalise(text: str) -> str:
    """Lower case, keep letters, digits, '.', '_' and '-', one space between words."""
    return " ".join(re.sub(r"[^a-z0-9._\-]+", " ", text.lower()).split())


def _stem(word: str) -> str:
    """'started' -> 'start', 'defects' -> 'defect': prose and JSON keys inflect differently."""
    for ending in ("ing", "ed", "s"):
        if word.endswith(ending) and len(word) - len(ending) >= 4:
            return word[: -len(ending)]
    return word


def _content_words(text: str) -> set[str]:
    return {_stem(w) for w in _normalise(text).replace("_", " ").replace("-", " ").split()
            if len(w) >= 4 and w.isalpha() and w not in STOPWORDS}


def is_conclusion(claim: str) -> bool:
    """'No batch anomaly found', 'Follow the SOP checks': no tool result states these.

    The prompt asks the model to leave them out; the 3B model often doesn't. They are
    left out of the score, neither supported nor unsupported.
    """
    text = claim.split(":", 1)[1] if claim.lower().startswith("possible") and ":" in claim else claim
    return bool(CONCLUSION.match(text.strip()))


def _tool_lines(finding: dict[str, Any]) -> list[str]:
    return [f"[{c.get('name')}] args={json.dumps(c.get('args') or {})} result={_cut(c.get('result'))}"
            for c in finding.get("tool_calls") or []]


def build_prompt(finding: dict[str, Any]) -> str:
    lines = [
        f"Specialist: {finding.get('specialist')}",
        f"Hypothesis: {finding.get('hypothesis')}",
        "Evidence:",
        *[f"- {e}" for e in finding.get("evidence") or []],
        "",
        "Tool results the investigator saw:",
        *_tool_lines(finding),
        "",
        INSTRUCTIONS,
    ]
    return "\n".join(lines)


def judgeable(finding: dict[str, Any]) -> bool:
    """Only completed findings that rest on at least one tool result can be judged."""
    return finding.get("status") == "ok" and bool(finding.get("tool_calls"))


def _words(normalised: str) -> set[str]:
    """'days_ago 12.1' -> {'days', 'ago', '12.1'}: JSON keys and prose spell words differently."""
    return set(normalised.replace("_", " ").split())


def _numbers(text: str) -> list[float]:
    return [float(n) for n in NUMBER.findall(text)]


def _found(quote: str, seen: str, seen_numbers: set[float]) -> bool:
    """A quote is found in the tool results: short, its numbers all there, most of its words too."""
    q = _normalise(quote)
    if quote.strip().upper() == "NONE" or not MIN_QUOTE_CHARS <= len(q) <= MAX_QUOTE_CHARS:
        return False
    if any(n not in seen_numbers for n in _numbers(q)):
        return False
    words = {w for w in _words(q) if not NUMBER.fullmatch(w)}
    return not words or len(words & _words(seen)) >= QUOTE_WORDS_FOUND * len(words)


def _same_key_values(quote: str, seen: str) -> list[float]:
    """'filter_dp_pa mean: 256.46' -> the value of 'filter_dp_pa mean' in every tool result.

    The window and the baseline use the same keys; the model often quotes the right key
    from the wrong result, and a claim's delta needs the value from the other one.
    """
    m = re.fullmatch(r"(?:.*\s)?(\S+ \S+) " + NUMBER.pattern, _normalise(quote))
    if not m or NUMBER.fullmatch(m.group(1).split()[0]):
        return []
    return [float(n) for n in re.findall(r"(?<!\S)" + re.escape(m.group(1)) + r" (" + NUMBER.pattern + ")", seen)]


def _calculations(numbers: list[float]) -> set[float]:
    """The quoted numbers and every difference, sum, ratio and percent change of two of them."""
    out = {abs(n) for n in numbers}
    for a, b in permutations(numbers, 2):
        out |= {abs(a - b), abs(a + b)}
        if b:
            out |= {abs(a / b), abs((a - b) / b * 100)}
    return out


def _matches(number: str, candidates: set[float]) -> bool:
    """'40' matches 40.19 and '20.16' matches 20.159999: equal within the claim's rounding."""
    decimals = len(number.partition(".")[2])
    half_unit = 0.5 * 10 ** -decimals + 1e-9
    return any(abs(abs(float(number)) - c) <= half_unit for c in candidates)


def supported(claim: Claim, seen: str) -> bool:
    """One claim and its quotes against the normalised tool results (see the module docstring)."""
    seen_numbers = set(_numbers(seen))
    if not all(_found(q, seen, seen_numbers) for q in claim.quotes):
        return False
    if not _content_words(claim.claim) & _content_words(" ".join(claim.quotes)):
        return False
    quoted = [n for q in claim.quotes for n in _numbers(_normalise(q))]
    quoted += [n for q in claim.quotes for n in _same_key_values(q, seen) if n not in quoted]
    candidates = _calculations(quoted)
    return all(float(n) in seen_numbers or _matches(n, candidates)
               for n in NUMBER.findall(_normalise(claim.claim)))


def verify(claims: Claims, finding: dict[str, Any]) -> dict[str, Any]:
    """Score the model's claims: the share that check out against the tool results."""
    seen = _normalise(" ".join(_tool_lines(finding)))
    facts = [c for c in claims.claims if not is_conclusion(c.claim)]
    left_out = len(claims.claims) - len(facts)
    if not facts:
        return {"score": None, "claims": 0, "unsupported": [], "left_out": left_out,
                "reason": "no factual claims to check (conclusions and advice only)"}
    unsupported = [c.claim for c in facts if not supported(c, seen)]
    total = len(facts)
    return {
        "score": round((total - len(unsupported)) / total, 3),
        "claims": total,
        "unsupported": unsupported,
        "left_out": left_out,
        "reason": f"{total - len(unsupported)} of {total} claims supported by the tool results",
    }


def make_judge_model() -> Any:
    from langchain_openai import ChatOpenAI

    from app.config import get_settings
    from app.services.llm import LLM_TIMEOUT_SECONDS

    s = get_settings()
    return ChatOpenAI(
        base_url=s.llm_base_url,
        model=s.llm_model,
        api_key=s.openai_api_key or "not-needed",
        temperature=0.0,
        timeout=LLM_TIMEOUT_SECONDS,
        max_retries=1,
    )


def _json_text(text: str) -> str:
    """The outermost {...}, or [...] when the reply is a bare list; models add prose and fences."""
    start = min((i for i in (text.find("{"), text.find("[")) if i >= 0), default=-1)
    end = text.rfind("]" if start >= 0 and text[start] == "[" else "}")
    return text[start : end + 1] if 0 <= start < end else text


def judge_finding(finding: dict[str, Any], model: Any) -> dict[str, Any]:
    """{"score", "claims", "unsupported", "reason"}, or {"error"} when the judge gives no valid reply."""
    from langchain_core.messages import AIMessage, HumanMessage, SystemMessage

    conversation: list[Any] = [SystemMessage(content=SYSTEM), HumanMessage(content=build_prompt(finding))]
    for attempt in (1, 2):
        try:
            reply = model.invoke(conversation)
        except Exception as exc:  # noqa: BLE001
            return {"error": f"{type(exc).__name__}: {exc}"}
        text = reply.content if isinstance(reply.content, str) else json.dumps(reply.content)
        try:
            # Small models sometimes repeat a key; the first one is the answer, not the echo.
            data = json.loads(_json_text(text), object_pairs_hook=lambda pairs: dict(reversed(pairs)))
            if isinstance(data, list):  # the claims without their wrapper
                data = {"claims": data}
            return verify(Claims.model_validate(data), finding)
        except (ValidationError, ValueError) as exc:
            if attempt == 2:
                return {"error": f"no valid reply after one repair: {str(exc)[:200]}"}
            conversation += [
                AIMessage(content=text),
                HumanMessage(content=f"That reply was not valid:\n{exc}\nReply with the corrected JSON object only."),
            ]
    raise AssertionError("unreachable")
