"""Text normalization shared by the lexicon builder and the converter."""

from __future__ import annotations

import re

_DIACRITICS = re.compile(r"[ؐ-ًؚ-ٰٟۖ-ۭـ]")  # harakat, tatweel
_ARABIC_MAP = str.maketrans({"أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ى": "ي", "ة": "ه", "گ": "ك", "پ": "ب",
                             "ڤ": "ف", "چ": "ج", "ی": "ي", "ک": "ك"})
# One token: an Arabic-script word, or a Latin/Arabizi word (letters, digits used as letters, apostrophes).
_TOKEN = re.compile(r"[ء-ي]+|[a-z0-9']+")


def norm_arabic(word: str) -> str:
    return _DIACRITICS.sub("", word).translate(_ARABIC_MAP)


def tokens(text: str) -> list[tuple[str, str]]:
    """[(token, kind)] where kind is "ar" (Arabic script) or "lat" (Latin/Arabizi/number)."""
    out = []
    for m in _TOKEN.finditer(norm_arabic(text).lower()):
        t = m.group().strip("'")
        if not t:
            continue
        out.append((t, "ar" if "ء" <= t[0] <= "ي" else "lat"))
    return out
