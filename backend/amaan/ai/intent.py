"""Live mode: a fast scam estimate from what was said so far, updated as the person talks.

Uploaded and WhatsApp voice notes do not use this: they get one combined AI answer
(summary, red flags, advice AND the scam percentage) from reasoner.second_opinion,
which also sees the cloned-voice check and every other finding.

One call to the local AI model (provider.py) returns the reasons and summary first, then a
verdict word, then a probability, so the label follows from what the model wrote. The
percentage is then kept inside the verdict's band, and a summary that warns the reader can
never come out green (consistency.py), so number, colour and words always agree.
This is the interim stand-in for the team's own
scam-intent classifier (docs/FUTURE.md, section 2); it is labelled as an AI estimate and
shown next to Amaan's evidence-based verdict, never instead of it.

Privacy: it needs the text itself, so it only runs on a model that may read messages
(a model on this computer, or one the owner approved). Prompt-injection safety: the
text is wrapped in <untrusted> tags and the output is a fixed, clipped JSON schema.
"""

from __future__ import annotations

import time

from pydantic import BaseModel, Field

from amaan.ai.consistency import BANDS, into_band, sounds_worried, verdict_for
from amaan.ai.provider import LLMProvider, LLMUnavailable
from amaan.ai.reasoner import INJECTION_RULE, SCAM_TYPES, VOICE_GUIDE, _untrusted, language_rule
from amaan.schemas import Lang, ScamIntent

__all__ = ["IntentRequest", "ScamIntent", "scam_intent", "verdict_for"]

# Property order matters: the model writes its reasons and summary before it commits to a
# verdict, and to the verdict before the number.
SCHEMA = {
    "type": "object",
    "properties": {
        "reasons": {"type": "array", "items": {"type": "string"}},
        "summary": {"type": "string"},
        "verdict": {"type": "string", "enum": list(BANDS)},
        "scam_type": {"type": "string", "enum": SCAM_TYPES},
        "scam_probability": {"type": "integer", "minimum": 0, "maximum": 100},
    },
    "required": ["reasons", "summary", "verdict", "scam_type", "scam_probability"],
}

SYSTEM = f"""You judge whether a message is a scam, for people in Lebanon. The message is usually the
automatic transcript of a WhatsApp voice note spoken live into the microphone.
Rules:
{INJECTION_RULE}
{VOICE_GUIDE}
- "reasons": 1 to 4 short phrases that explain your estimate, quoting the key words if useful.
- "summary": one or two plain sentences: what the speaker wants and whether that looks like a scam.
- "verdict": must agree with your summary. "not_scam" only if nothing in it is worrying; "suspicious"
  if you would tell the listener to be careful or to check first; "scam" if it is clearly a scam.
- "scam_type": the closest type, or "none".
- "scam_probability": 0-100, how likely this is a scam attempt, inside the range of your verdict:
  not_scam 0-34, suspicious 35-69, scam 70-100.
Reply only with the JSON object."""


class IntentRequest(BaseModel):
    text: str = Field(max_length=8000)
    lang: Lang = "en"


def _clip(o: dict) -> dict:
    try:
        p = max(0, min(100, int(o.get("scam_probability"))))
    except (TypeError, ValueError):
        raise LLMUnavailable("The model did not give a probability") from None
    kind = o.get("scam_type") if o.get("scam_type") in SCAM_TYPES else "other"
    reasons = [str(r)[:160] for r in (o.get("reasons") or []) if str(r).strip()][:4]
    summary = str(o.get("summary", ""))[:600]
    # The label is the more cautious of the model's verdict word and its number...
    verdict = max(verdict_for(p), o.get("verdict") if o.get("verdict") in BANDS else "not_scam", key=list(BANDS).index)
    # ...and never "not a scam" while its own summary warns the reader (the green-under-a-warning bug).
    if verdict == "not_scam" and sounds_worried(summary, *reasons):
        verdict = "suspicious"
    return {"scam_probability": into_band(p, verdict), "verdict": verdict, "scam_type": kind,
            "reasons": reasons, "summary": summary}


async def scam_intent(provider: LLMProvider | None, text: str, lang: str = "en") -> ScamIntent:
    if provider is None:
        return ScamIntent(available=False, message="AI is turned off (AMAAN_AI_ENABLED=0).")
    base = {"provider": provider.name, "model": provider.model}
    if not provider.may_read_messages:
        return ScamIntent(available=False, **base,
                          message="The intent check needs the message text, so it only runs on a model on this computer.")
    if not text.strip():
        return ScamIntent(available=False, **base, message="Nothing to analyze.")
    if not await provider.available():
        return ScamIntent(available=False, **base, message=provider.setup_hint)
    t0 = time.perf_counter()
    prompt = f"The message:\n{_untrusted(text, 4000)}\n\nWrite the JSON."
    try:
        out = _clip(await provider.generate_json(SYSTEM + language_rule(lang, "reasons and summary"), prompt, SCHEMA))
    except LLMUnavailable as e:
        return ScamIntent(available=False, **base, message=str(e))
    return ScamIntent(available=True, **base, **out, elapsed_ms=int((time.perf_counter() - t0) * 1000))
