"""BM25 keyword scoring, written out (about 40 lines; see lab L9).

Vectors match meaning but are blind to codes like `BOOTH-07` or `SOP-PAINT-016`; BM25
matches exact words, weighting rare words up (IDF), repeated words with diminishing
returns (K1) and long chunks down (B).
"""

from __future__ import annotations

import math
import re
from collections import Counter
from collections.abc import Sequence
from functools import lru_cache

K1, B = 1.5, 0.75
_TOKEN = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
# Words so common they only add noise (the lab shows "a" promoting an unrelated chunk).
STOPWORDS = frozenset(
    "a an and are as at be by for from has in is it its of on or that the this to was were "
    "with when what which who how not no do does any all if then than so".split()
)


def _stem(token: str) -> str:
    """Light plural folding: craters -> crater, fisheyes -> fisheye (not 'pass', 'gloss')."""
    if len(token) > 3 and token.endswith("s") and not token.endswith("ss"):
        return token[:-1]
    return token


def tokenize(text: str) -> list[str]:
    out: list[str] = []
    for tok in _TOKEN.findall(text.lower().replace("_", " ")):
        if tok in STOPWORDS:
            continue
        out.append(_stem(tok))
        # "booth-03" also counts as "booth" + "03"; "sop-paint-002" stays findable whole.
        if "-" in tok:
            out.extend(_stem(p) for p in tok.split("-") if p not in STOPWORDS)
    return out


class BM25:
    def __init__(self, texts: Sequence[str]) -> None:
        self.docs = [Counter(tokenize(t)) for t in texts]
        self.lengths = [sum(c.values()) for c in self.docs]
        self.avg_len = (sum(self.lengths) / len(self.lengths)) if self.lengths else 0.0
        self.df: Counter[str] = Counter(t for c in self.docs for t in c)

    def idf(self, term: str) -> float:
        n, df = len(self.docs), self.df.get(term, 0)
        return math.log(1 + (n - df + 0.5) / (df + 0.5))

    def scores(self, query: str) -> list[float]:
        terms = tokenize(query)
        out = []
        for tf, length in zip(self.docs, self.lengths):
            s = 0.0
            for term in terms:
                f = tf.get(term)
                if f:
                    s += self.idf(term) * f * (K1 + 1) / (f + K1 * (1 - B + B * length / self.avg_len))
            out.append(s)
        return out


@lru_cache(maxsize=4)
def index_for(texts: tuple[str, ...]) -> BM25:
    """One BM25 index per corpus version (the texts tuple is the cache key)."""
    return BM25(texts)
