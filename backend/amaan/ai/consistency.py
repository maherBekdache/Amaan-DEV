"""Keep an AI answer's label (risk level, percentage, colour) in line with its own words.

A small model sometimes writes a cautious summary ("this could be a scam, verify first")
and then picks "low" risk or a low percentage, so the screen showed green under a warning.
Two guards:
1. The JSON schemas put the words first and the label last, so the model commits to
   the label after it has written what it thinks (see reasoner.py and intent.py).
2. If the words still sound worried while the label says "fine", the label is raised.
   Never lowered: a missed warning is worse than an extra "be careful".
"""

from __future__ import annotations

import re

# Phrases that mean "be careful". Chosen so they are not normally negated
# ("not suspicious" would match a bare "suspicious", so that word only counts in a phrase).
_WORRIED_EN = (
    r"be (?:very |extra )?(?:careful|cautious|wary|alert)", r"caution", r"red flags?", r"warning signs?",
    r"(?:could|might|may|can) be (?:a |an )?(?:scam|fraud|phishing|fake|trick|impersonat)",
    r"(?:likely|possibl[ey]|potential(?:ly)?|probabl[ey]|typical|classic|common) (?:a )?(?:scam|fraud|phishing)",
    r"(?:looks|seems|sounds|appears)(?: to be)? (?:like )?(?:a |an )?(?:scam|suspicious|fraud|fake|phishing|risky|dangerous)",
    r"(?:somewhat|slightly|a bit|quite|highly|very|is|are) suspicious", r"suspicious (?:request|link|message|sign)",
    r"do not (?:send|share|click|open|pay|transfer|reply)", r"don'?t (?:send|share|click|open|pay|transfer|reply)",
    r"verify (?:it|this|the|with|who|before|first)", r"double[- ]check",
    r"confirm (?:it|this|with|who|their|the (?:sender|caller|person))", r"call (?:them|the person|the sender) (?:back |first|on)",
    r"impersonat", r"pretend(?:s|ing)? to be",
)
# Arabic (the AI answers in Arabic when the app is in Arabic).
_WORRIED_AR = re.compile("احذر|حذر|انتبه|مشبوه|احتيال|نصب|خداع|تحقق|تأكد|لا ترسل|لا تشارك|لا تحول|لا تضغط|لا تدفع|ينتحل|منتحل")
_CALM_AR = re.compile(r"(?:لا|ليس|ليست|لم|بدون|غير|أي)\s+(?:\S+\s+){0,3}$")
_CALM = re.compile(r"\b(?:no|not|nothing|isn'?t|doesn'?t|does not|is not|without|any)\b[^.]{0,30}$", re.IGNORECASE)
_WORRIED = re.compile("|".join(_WORRIED_EN), re.IGNORECASE)


def sounds_worried(*texts: str) -> bool:
    """True if the AI's own words warn the reader, so a green label would contradict them.
    Pass the summary (and reasons), not the generic advice: "never share codes" is said about everything."""
    for text in texts:
        if not text:
            continue
        for pattern, calm in ((_WORRIED, _CALM), (_WORRIED_AR, _CALM_AR)):
            for m in pattern.finditer(text):
                # "there are no red flags", "nothing suspicious", "not a scam": a negation just before it.
                if not calm.search(text[max(0, m.start() - 40):m.start()]):
                    return True
    return False


# 0-34 not a scam (green), 35-69 suspicious (amber), 70-100 scam (red). Shared with the web and phone apps.
BANDS = {"not_scam": (0, 34), "suspicious": (35, 69), "scam": (70, 100)}


def verdict_for(p: int) -> str:
    return "scam" if p >= 70 else "suspicious" if p >= 35 else "not_scam"


def into_band(p: int, verdict: str) -> int:
    lo, hi = BANDS[verdict]
    return max(lo, min(hi, p))
