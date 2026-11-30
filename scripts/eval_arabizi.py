"""Score the Arabizi converter on backend/tests/data/arabizi_eval.tsv (word accuracy).

  backend\.venv\Scripts\python.exe scripts\eval_arabizi.py          # score + list mistakes
  backend\.venv\Scripts\python.exe scripts\eval_arabizi.py --tune   # grid-search the weights
"""
from __future__ import annotations

import itertools
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from amaan.arabizi.converter import WEIGHTS, Converter, Lexicon  # noqa: E402

EVAL = ROOT / "backend" / "tests" / "data" / "arabizi_eval.tsv"


def load():
    rows = []
    for line in EVAL.read_text(encoding="utf-8").splitlines():
        if line.strip() and not line.startswith("#"):
            src, gold = line.split("\t")
            rows.append((src, gold))
    return rows


def score(conv, rows, show=False):
    ok = total = 0
    for src, gold in rows:
        out = conv.convert(src)[0]
        o, g = out.split(), gold.split()
        hits = sum(a == b for a, b in zip(o, g)) if len(o) == len(g) else 0
        ok += hits
        total += len(g)
        if show and out != gold:
            print(f"  {src}\n    got  {out}\n    want {gold}")
    return ok / total


def main():
    rows = load()
    lex = Lexicon()
    if "--tune" in sys.argv:
        grid = {"align": [2.0, 3.0, 4.0], "freq": [.4, .6, .8, 1.0], "oov": [-2, 0, 2, 4],
                "en": [-2, -1, 0], "pair": [.6, .9, 1.2]}
        best = (0, None)
        for vals in itertools.product(*grid.values()):
            w = dict(zip(grid, vals))
            acc = score(Converter(lex, **w), rows)
            if acc > best[0]:
                best = (acc, w)
                print(f"{acc:.3f} {w}", flush=True)
        print("best", best)
        return
    acc = score(Converter(lex), rows, show=True)
    print(f"word accuracy {acc:.1%} on {len(rows)} sentences (weights {WEIGHTS})")


if __name__ == "__main__":
    main()
