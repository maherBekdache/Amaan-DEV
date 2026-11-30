# Synced from lebanese-transliterator by scripts/export_to_amaan.py. Edit it there, not here.
"""Text handling shared by the PyTorch and NumPy runtimes (no PyTorch import here).

plan()            cut a text into pieces to convert and verbatim pieces (spaces, punctuation, quotes, brackets,
                  line breaks) that are copied as they are
expected_words()  how many Arabic words an Arabizi piece should give (catches added or dropped words)
"""

from __future__ import annotations

import re

CLITIC_WORDS = {"el", "l", "il", "al", "bel", "bl", "b", "bi", "bil", "3al", "3el", "3l", "3a", "lal", "lel", "lil", "la", "w",
                "wel", "fel", "fl"}
LATIN_WORD = re.compile(r"[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9'\u2019-]*")
# Arabizi words written as several Arabic words (extra words they add).
EXPANDS = {"inshallah": 2, "inshalla": 2, "nshalla": 2, "inchallah": 2, "inshalah": 2, "inshala": 2,
           "mashallah": 2, "mashalla": 2, "machallah": 2, "mshalla": 2, "isa": 2}
WORD_RE = re.compile(r"[\w\u0621-\u064a\ue000-\ue03f]")


_EDGE = re.compile(r"^([^\w\u0600-\u06ff]*)(.*?)([^\w\u0600-\u06ff$%]*)$", re.S)


def peel(sentence: str) -> tuple[str, str, str]:
    """('"', 'kifak ya Rami', '?" !!!') - quotes, brackets and punctuation at both ends are kept verbatim."""
    lead, core, trail = _EDGE.match(sentence).groups()
    if lead.endswith(("+", "@", "#", "$")):        # +961..., @handle, #tag, $50 belong to the text
        core = lead[-1] + core
        lead = lead[:-1]
    # hala' / 'ale: an apostrophe glued to a Latin word is a letter (hamza / qaf), not a quote; 'kifak' stays quoted
    lq, tq = lead.endswith(("'", "’")), trail.startswith(("'", "’"))
    if lq != tq:
        if lq and re.match(r"[A-Za-z]", core):
            core, lead = lead[-1] + core, lead[:-1]
        elif tq and re.search(r"[A-Za-z]$", core):
            core, trail = core + trail[0], trail[1:]
    return lead, core, trail


_DELIM = re.compile(r"(\s*[\"\u201c\u201d\xab\xbb()\[\]{}<>*_~]+\s*|\s*\n\s*|(?<=[.!?\u061f])\s+)")


def plan(text: str, max_chars: int = 200) -> list[tuple[str, bool]]:
    """[(text, convert?)]: sentences / bracketed parts to convert, and the verbatim text between them."""
    out: list[tuple[str, bool]] = []
    for seg in _DELIM.split(text):
        if not seg:
            continue
        if _DELIM.fullmatch(seg):
            out.append((seg, False))
            continue
        lead, core, trail = peel(seg)
        if lead:
            out.append((lead, False))
        while len(core) > max_chars:                 # very long sentence: cut at a space
            cut = core.rfind(" ", 0, max_chars)
            cut = cut if cut > 50 else max_chars
            out += [(core[:cut], True), (" ", False)]
            core = core[cut:].lstrip()
        if core:
            out.append((core, True))
        if trail:
            out.append((trail, False))
    return out


def count_words(text: str) -> int:
    return sum(1 for w in text.split() if WORD_RE.search(w))


def expected_words(model_input: str) -> tuple[int, int]:
    """Arabizi maps almost one-to-one onto Arabic words; standalone clitics (el, 3al, l) join the next word."""
    words = [w for w in model_input.split() if WORD_RE.search(w)]
    n = len([w for w in words if w.lower() not in CLITIC_WORDS])
    extra = sum(EXPANDS.get(re.sub(r"[^a-z0-9]", "", w.lower()), 0) for w in words)
    # و: written as its own word by convention (رامي و جاد), but people may also type it joined (wel, wbokra)
    joinable = sum(1 for w in words if w.lower() in ("w", "wa", "o"))
    return max(0, n - joinable - (1 if n > 6 else 0)), n + extra + joinable + (1 if n > 6 else 0)


def drop_added_punct(src: str, out: str) -> str:
    """The model sometimes adds a ? or ! the user never typed (kifak! -> كيفك?!). Punctuation is copied, not invented:
    extra marks are removed, first the ones next to other punctuation, then from the end."""
    for ch in "?!.,؟":
        extra = out.count(ch) - src.count(ch) - (src.count("?") if ch == "؟" else 0)
        while extra > 0:
            pos = [m.start() for m in re.finditer(re.escape(ch), out)]
            glued = [i for i in pos if (i + 1 < len(out) and out[i + 1] in "?!.,؟") or (i and out[i - 1] in "?!.,؟")]
            i = (glued or pos)[-1]
            out = (out[:i] + out[i + 1:]).rstrip() if i == len(out) - 1 else out[:i] + out[i + 1:]
            extra -= 1
    return out


def keep_typed_case(src: str, out: str) -> str:
    """Latin words the model copied keep the casing they were typed with (BLOM, not blom)."""
    typed: dict[str, str] = {}
    for w in LATIN_WORD.findall(src):
        typed.setdefault(w.lower(), w)
    return LATIN_WORD.sub(lambda m: typed.get(m.group().lower(), m.group()) if m.group().islower() else m.group(), out)


ARABIC_APOS = re.compile(r"(?<=[ء-ي])['’]|['’](?=[ء-ي])")


def drop_arabic_apostrophes(out: str) -> str:
    """hala' -> هلأ, not هلأ': an apostrophe typed as the hamza / qaf is already in the Arabic letters."""
    return ARABIC_APOS.sub("", out)


def tidy_output(src: str, out: str) -> str:
    """Final pass on a converted sentence (after placeholders are restored)."""
    return keep_typed_case(src, drop_added_punct(src, drop_arabic_apostrophes(out)))
