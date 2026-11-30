"""AI Arabizi -> Arabic: the compact neural transliterator (9.1M parameters) running on NumPy, CPU only.

Model, vocabulary and English-protection data live in amaan/data/arabizi_model/, and neural_runtime.py,
neural_protection.py and neural_textplan.py are synced copies: all exported from the lebanese-transliterator
project with scripts/export_to_amaan.py (run it again after retraining).

English, links, emails and numbers are protected in code and restored exactly; spaces, punctuation, quotes and
line breaks are copied verbatim. A sentence whose AI output looks wrong (lost English, Latin text that was not in
the input, added or dropped words, repetition) is converted by the rule-based converter instead, and flagged.
"""

from __future__ import annotations

import json
import logging
import threading
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

log = logging.getLogger("amaan.arabizi")
MODEL_DIR = Path(__file__).resolve().parents[1] / "data" / "arabizi_model"
EOS, UNK = 2, 3


@dataclass
class NeuralResult:
    text: str
    flags: list[str] = field(default_factory=list)
    uncertain: list[dict] = field(default_factory=list)
    confidence: float = 1.0
    fallback: bool = False


class NeuralConverter:
    def __init__(self, model_dir: Path = MODEL_DIR):
        from amaan.arabizi.neural_protection import PLACEHOLDERS, EnglishProtector, load_resources
        from amaan.arabizi.neural_runtime import NumpyModel
        self.model = NumpyModel(model_dir / "model_fp16.npz")
        chars = json.loads((model_dir / "vocab.json").read_text(encoding="utf-8"))
        self.itos = ["<pad>", "<s>", "</s>", "<unk>"] + PLACEHOLDERS + [c for c in chars if c not in PLACEHOLDERS]
        self.stoi = {c: i for i, c in enumerate(self.itos)}
        self.protector = EnglishProtector(load_resources(model_dir / "protection.json"))
        self.max_src = self.model.cfg["max_len"] - 2
        self.lock = threading.Lock()   # one decode at a time keeps memory flat

    def _encode(self, s: str) -> list[int]:
        return [self.stoi.get(c, UNK) for c in s][: self.max_src - 1] + [EOS]

    def _decode_ids(self, ids) -> str:
        out = []
        for i in ids:
            i = int(i)
            if i == EOS:
                break
            if i >= 4:
                out.append(self.itos[i])
        return "".join(out)

    def _problems(self, sent: str, prot, raw: str) -> list[str]:
        from amaan.arabizi.neural_protection import restore
        from amaan.arabizi.neural_textplan import LATIN_WORD, count_words, expected_words
        _, problems = restore(raw, prot.spans)
        allowed = {w.lower() for w in LATIN_WORD.findall(sent)}
        problems += [f"Latin text not in the input: {w!r}" for w in LATIN_WORD.findall(raw) if w.lower() not in allowed]
        lo, hi = expected_words(prot.model_input)
        n = count_words(raw)
        if not lo <= n <= hi:
            problems.append(f"{n} words, expected {lo}-{hi}")
        words = raw.split()
        if len(words) >= 6:
            _, k = Counter(words).most_common(1)[0]
            if k >= 4:
                problems.append(f"repeated word x{k}")
        return problems

    def convert(self, text: str, rules_fallback=None) -> NeuralResult:
        from amaan.arabizi.neural_protection import restore
        from amaan.arabizi.neural_textplan import plan, tidy_output
        steps = plan(text)
        sents = [s for s, convert in steps if convert]
        res = NeuralResult("")
        if not sents:
            res.text = text
            return res
        prots = [self.protector.protect(s) for s in sents]
        ids = [self._encode(p.model_input) for p in prots]
        src = np.zeros((len(ids), max(len(x) for x in ids)), dtype=np.int64)
        for k, x in enumerate(ids):
            src[k, :len(x)] = x
        with self.lock:
            out, conf = self.model.greedy(src)
        converted = []
        for k, (sent, prot) in enumerate(zip(sents, prots)):
            raw = self._decode_ids(out[k])
            problems = self._problems(sent, prot, raw)
            # lost/duplicated English, invented Latin text or a word loop: the AI output cannot be used. A word count
            # outside the expected range alone is only a doubt (و written apart, ولا split): keep it, flagged.
            serious = any(p.startswith(("placeholder", "Latin text", "repeated")) for p in problems)
            if serious and rules_fallback is not None:
                converted.append(rules_fallback(sent))
                res.flags.append(f"“{sent[:40]}”: AI output looked wrong ({'; '.join(problems)}), used the rules")
                res.fallback = True
            else:
                converted.append(tidy_output(sent, restore(raw, prot.spans)[0]))
                res.flags += [f"check: {p}" for p in problems]
            res.uncertain += [{"word": t.text, "guess": t.label, "confidence": round(t.conf, 2)} for t in prot.uncertain]
        it = iter(converted)
        res.text = "".join(next(it) if convert else s for s, convert in steps)
        res.confidence = float(conf.min())
        if res.confidence < .6:
            res.flags.append(f"low confidence ({res.confidence:.2f})")
        return res


_neural: NeuralConverter | None = None
_failed = False
_load_lock = threading.Lock()


def available() -> bool:
    return (MODEL_DIR / "model_fp16.npz").exists()


def get_neural() -> NeuralConverter | None:
    global _neural, _failed
    with _load_lock:
        if _neural is None and not _failed and available():
            try:
                _neural = NeuralConverter()
            except Exception:  # noqa: BLE001 - a broken model must not take the API down
                log.exception("could not load the Arabizi AI model")
                _failed = True
    return _neural
