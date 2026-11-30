"""Build the Arabizi converter's word statistics.

Output: backend/amaan/data/arabizi_lexicon.json.gz
  uni:  Arabic word -> count      (Lahgtna Lebanese, human-checked transcripts only)
  bi:   "w1 w2" -> count          (Lahgtna word pairs, for context ranking)
  en:   English word -> count     (Latin words only from the Lebanese YouTube transcripts,
                                   rescaled to Lahgtna's size; scores English words not in the dictionary)
  dict: English dictionary        (50k most used English words, OpenSubtitles 2018 via hermitdave/FrequencyWords,
                                   in frequency order). A word found here stays English as typed, except:
                                   - rare entries (rank > 20,000) that read as a common Lahgtna word ("bade" = بدي)
                                   - words in backend/amaan/data/arabizi_not_english.txt (applied when the app starts)

Test splits are skipped so ASR test scores stay clean.

Usage:  backend\\.venv\\Scripts\\python.exe scripts\\build_arabizi_lexicon.py ["C:\\...\\ASR v2"]
"""

from __future__ import annotations

import csv
import gzip
import hashlib
import json
import sys
import urllib.request
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from amaan.arabizi.normalize import tokens  # noqa: E402

ASR = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(r"C:\Users\tahar\Documents\ASR v2")
OUT = Path(__file__).resolve().parents[1] / "backend" / "amaan" / "data" / "arabizi_lexicon.json.gz"
MIN_UNI, MIN_BI, MIN_EN = 1, 2, 3
EN_DICT_URL = "https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/en/en_50k.txt"
EN_DICT_CACHE = Path(__file__).resolve().parent / ".cache" / "en_50k.txt"
COMMON_RANK = 20_000  # English words this common are trusted; rarer ones may be Arabizi in disguise
CLASH_RATIO = 20      # ...if their Arabic reading is this many times likelier (per word of text)


def lahgtna_counts() -> tuple[Counter, Counter, int]:
    uni: Counter[str] = Counter()
    bi: Counter[str] = Counter()
    n = 0
    lah = ASR / "data" / "lebanese_lahgtna_dataset"
    for split in ("train", "validation"):
        for row in json.loads((lah / f"{split}.json").read_text(encoding="utf-8")):
            toks = [t for t, kind in tokens(row["text"]) if kind == "ar"]
            n += 1
            uni.update(toks)
            bi.update(f"{a} {b}" for a, b in zip(toks, toks[1:]))
    return uni, bi, n


def youtube_english(lahgtna_tokens: int) -> tuple[dict[str, float], float]:
    en: Counter[str] = Counter()
    yt_total = 0
    with open(ASR / "dataset_project" / "manifests" / "raw_transcripts_english_latin.csv", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            if row["split"] == "test":
                continue
            toks = tokens(row["raw_text"])
            yt_total += len(toks)
            en.update(t for t, kind in toks if kind == "lat" and t.isalpha() and len(t) > 1)
    scale = lahgtna_tokens / max(yt_total, 1)
    return {k: round(v * scale, 2) for k, v in en.items() if v >= MIN_EN}, scale


def english_dictionary() -> list[tuple[str, int]]:
    if not EN_DICT_CACHE.exists():
        EN_DICT_CACHE.parent.mkdir(exist_ok=True)
        print(f"downloading {EN_DICT_URL}")
        with urllib.request.urlopen(EN_DICT_URL, timeout=60) as r:
            EN_DICT_CACHE.write_bytes(r.read())
    out, seen = [], set()
    for line in EN_DICT_CACHE.read_text(encoding="utf-8").splitlines():
        parts = line.split()
        if len(parts) == 2 and parts[0].isascii() and parts[0].isalpha() and parts[0].lower() not in seen:
            seen.add(parts[0].lower())
            out.append((parts[0].lower(), int(parts[1])))
    return out


def arabizi_clashes(words: list[tuple[str, int]]) -> set[str]:
    """Rare dictionary words that read almost exactly as a common Lahgtna word ("bade" -> بدي)."""
    from amaan.arabizi.converter import VOWELS, Lexicon, align_cost, lat_keys, units
    lex = Lexicon(OUT)
    en_total = sum(n for _, n in words)
    clashes = set()
    for rank, (w, n) in enumerate(words):
        if rank < COMMON_RANK:
            continue
        us = units(w)
        nv = sum(1 for u in us if u not in VOWELS)
        best = 0
        for key in lat_keys(us):
            if not key and nv > 1:
                continue
            for ar in lex.index.get(key, ())[:200]:
                if lex.uni[ar] >= 20 and lex.uni[ar] > best and align_cost(tuple(us), ar) <= 1.0:
                    best = lex.uni[ar]
        if best and (best / lex.total) / (n / en_total) >= CLASH_RATIO:
            clashes.add(w)
    return clashes


def write(data: dict) -> None:
    OUT.write_bytes(gzip.compress(json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), 9))


def main() -> None:
    uni, bi, n = lahgtna_counts()
    en, scale = youtube_english(sum(uni.values()))
    data = {
        "meta": {"lahgtna_utterances": n, "lahgtna_tokens": sum(uni.values()), "en_scale": round(scale, 4)},
        "uni": {k: v for k, v in uni.items() if v >= MIN_UNI},
        "bi": {k: v for k, v in bi.items() if v >= MIN_BI},
        "en": en,
    }
    write(data)  # the clash check below reads the Arabic side from this file

    words = english_dictionary()
    clashes = arabizi_clashes(words)
    data["dict"] = [w for w, _ in words if w not in clashes]
    data["meta"]["dict_sha256"] = hashlib.sha256(EN_DICT_CACHE.read_bytes()).hexdigest()
    data["meta"]["dict_clashes_removed"] = sorted(clashes)
    write(data)
    print(f"{n} Lahgtna utterances -> {len(data['uni'])} words, {len(data['bi'])} pairs; "
          f"{len(en)} YouTube English words; dictionary {len(data['dict'])} words "
          f"({len(clashes)} rare Arabizi look-alikes removed); {OUT.stat().st_size / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
