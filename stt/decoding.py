"""Loop-safe Whisper decoding (loop-guard-v1, the same guard the Lebanese model is benchmarked with).

Whisper writes one token at a time from its own previous output, so on unclear audio it can fall into a loop
("ايه ايه ايه ..." until the token limit). We decode normally and only when the result looks broken we decode
that window again with settings that resist repetition:
  1. greedy, output length capped by audio duration
  2. beam search 4 + repetition penalty 1.2 + no repeated 4-grams
  3. sampling at temperature 0.5, then 0.8 (fixed seeds, so results are reproducible)
  4. if every attempt loops: the least-looping attempt with its runs of repeats shortened ("collapsed")
Speech-rate limits come from 9,591 Lebanese transcripts: at most 15.8 tokens and 6.5 words per second.
"""

from __future__ import annotations

import re
import zlib

TOKENS_PER_SECOND, TOKEN_MARGIN = 16, 24
WORDS_PER_SECOND, WORD_MARGIN = 7, 10
RETRIES = [dict(num_beams=4, repetition_penalty=1.2, no_repeat_ngram_size=4),
           dict(do_sample=True, temperature=0.5, top_p=0.95, repetition_penalty=1.2, no_repeat_ngram_size=4),
           dict(do_sample=True, temperature=0.8, top_p=0.95, repetition_penalty=1.3, no_repeat_ngram_size=4)]


def _longest_runs(toks: list[str], max_n: int = 6) -> list[int]:
    """For n = 1..max_n: the most times any n-gram repeats back to back."""
    runs = []
    for n in range(1, max_n + 1):
        best = 1
        for i in range(len(toks) - n + 1):
            k = 1
            while toks[i + k * n:i + (k + 1) * n] == toks[i:i + n]:
                k += 1
            best = max(best, k)
        runs.append(best)
    return runs


def glitch_reason(text: str) -> str | None:
    toks = text.split()
    if not toks:
        return "empty"
    if re.search(r"(\w)\1{14,}", text):
        return "stretched_char"
    runs = _longest_runs(toks)
    if runs[0] >= 8:
        return f"word_x{runs[0]}"
    for n, k in enumerate(runs[1:], 2):
        if k >= 5:
            return f"{n}gram_x{k}"
    if len(toks) >= 40 and len(set(toks)) / len(toks) < 0.30:
        return "low_variety"
    return None


def compression_ratio(text: str) -> float:
    data = text.encode("utf-8")
    return len(data) / max(1, len(zlib.compress(data)))


def is_loop(text: str, seconds: float | None = None) -> bool:
    """True when the text repeats itself, compresses like a loop, or is faster than anyone speaks."""
    text = text.strip()
    if not text:
        return False
    if glitch_reason(text):
        return True
    if len(text) > 80 and compression_ratio(text) > 2.4:
        return True
    return bool(seconds) and len(text.split()) > WORDS_PER_SECOND * seconds + WORD_MARGIN


def token_cap(seconds: float, limit: int = 440) -> int:
    return int(min(limit, TOKENS_PER_SECOND * seconds + TOKEN_MARGIN))


def collapse_repeats(text: str, keep: int = 2) -> str:
    """Shorten any word or phrase repeated more than `keep` times in a row to `keep` copies."""
    toks = text.split()
    for n in range(6, 0, -1):
        out, i = [], 0
        while i < len(toks):
            gram, k = toks[i:i + n], 1
            while len(gram) == n and toks[i + k * n:i + (k + 1) * n] == gram:
                k += 1
            if len(gram) == n and k > keep:
                out += gram * keep
                i += k * n
            else:
                out.append(toks[i])
                i += 1
        toks = out
    return " ".join(toks)


def loop_score(text: str) -> float:
    return compression_ratio(text) + (5 if glitch_reason(text) else 0)


def retry(model, processor, features, seconds, language="ar", limit=440):
    """Re-decode one window (features shaped [1, 128, 3000]) until it stops looping. Returns (text, how)."""
    import torch

    attempts = []
    for k, settings in enumerate(RETRIES, 1):
        torch.manual_seed(1234 + k)
        with torch.inference_mode():
            out = model.generate(input_features=features, language=language, task="transcribe",
                                 max_new_tokens=token_cap(seconds, limit), **settings)
        text = processor.batch_decode(out, skip_special_tokens=True)[0].strip()
        if not is_loop(text, seconds):
            return text, f"retry{k}"
        attempts.append(text)
    return collapse_repeats(min(attempts, key=loop_score)), "collapsed"


def transcribe_batch(model, processor, audios, device, dtype, language="ar", limit=440):
    """audios: float32 16 kHz mono arrays of at most 30 s. Returns [(text, how)], how = greedy | retryN | collapsed."""
    import torch

    seconds = [len(a) / 16000 for a in audios]
    features = processor.feature_extractor(audios, sampling_rate=16000, return_tensors="pt").input_features
    features = features.to(device, dtype)
    with torch.inference_mode():
        out = model.generate(input_features=features, language=language, task="transcribe",
                             max_new_tokens=max(token_cap(s, limit) for s in seconds))
    results = []
    for i, text in enumerate(processor.batch_decode(out, skip_special_tokens=True)):
        text = text.strip()
        if is_loop(text, seconds[i]):
            results.append(retry(model, processor, features[i:i + 1], seconds[i], language, limit))
        else:
            results.append((text, "greedy"))
    return results
