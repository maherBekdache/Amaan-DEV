"""One verdict from all of Amaan's checks: rules, the AI card and the cloned-voice check.

The rules decide first (aggregate.py). The AI and the voice check can then only RAISE the
level, never lower it, and each raise is added as its own labelled Signal so the verdict
still shows its evidence (hard rule 3; owner's decision D21, 29 Nov 2026). The web and phone
apps apply the same mapping to the AI card they request themselves (frontend/src/lib/combine.ts).

Voice notes (WhatsApp live and chat exports) go through check_voice: transcribe, check the
words with the rules, check the voice for cloning, then ONE AI call that sees all of it and
returns the summary and the scam percentage together. All on this computer.
"""

from __future__ import annotations

import asyncio
import logging

from amaan.ai.reasoner import second_opinion
from amaan.schemas import (
    AIOpinion, CloneDetection, Evidence, EvidenceLabel, InputType, RiskLevel, Severity, Signal, TextRequest,
)
from amaan.scoring.aggregate import worst

log = logging.getLogger("amaan.combine")

_LEVEL = {Severity.high: RiskLevel.high, Severity.medium: RiskLevel.medium}


def ai_signal(op: AIOpinion | None) -> Signal | None:
    """The AI card as a reason. Voice notes carry a percentage; other checks a risk level."""
    if not op or not op.available:
        return None
    detail = op.summary or "; ".join(op.red_flags)
    if op.scam_probability is not None:
        p = op.scam_probability
        if op.scam_verdict == "scam":
            return Signal(id="ai_scam_intent", title=f"AI: this sounds like a scam ({p}%)", detail=detail,
                          severity=Severity.high, label=EvidenceLabel.automated_indicator, source="ai")
        if op.scam_verdict == "suspicious":
            return Signal(id="ai_scam_intent", title=f"AI: suspicious, check before you act ({p}%)", detail=detail,
                          severity=Severity.medium, label=EvidenceLabel.automated_indicator, source="ai")
        return None
    if op.risk == "high":
        return Signal(id="ai_summary", title="AI summary: this looks dangerous", detail=detail,
                      severity=Severity.high, label=EvidenceLabel.automated_indicator, source="ai")
    if op.risk == "medium":
        return Signal(id="ai_summary", title="AI summary: be careful", detail=detail,
                      severity=Severity.medium, label=EvidenceLabel.automated_indicator, source="ai")
    return None


def clone_signal(clone: CloneDetection | None) -> Signal | None:
    if not clone or clone.verdict != "LIKELY FAKE":
        return None
    return Signal(id="voice_clone", title="The voice may be AI-generated (cloned)",
                  detail="Amaan's voice check found signs of a synthetic voice. A cloned voice can sound like "
                         "someone you know: call that person on their usual number before you do what it asks.",
                  severity=Severity.medium, label=EvidenceLabel.automated_indicator, source="voice")


def raise_with(ev: Evidence, *signals: Signal | None) -> Evidence:
    """Add the AI / voice signals and raise the level to match them. Never lowers it."""
    added = [s for s in signals if s is not None]
    if not added:
        return ev
    before = ev.risk_level
    ev.signals = [*added, *ev.signals]
    ev.risk_level = worst(before, *(_LEVEL.get(s.severity, RiskLevel.low) for s in added))
    if ev.risk_level is not before:
        ev.explanation = (f"{ev.risk_level.value} risk: {added[0].title}. " + ev.explanation).strip()
    return ev


async def check_voice(analyzer, stt, ai, audio: bytes, filename: str = "voice.ogg",
                      content_type: str = "audio/ogg", lang: str = "en") -> Evidence | None:
    """Transcribe a voice note and run every check on it. None if it could not be transcribed."""
    from amaan.clients.stt import SttError

    async def clone() -> CloneDetection | None:
        try:
            return await stt.detect_clone(audio, filename, content_type, False)
        except SttError:
            return None  # an older speech server without the clone route, or a clip too short
        except Exception:  # never lose the transcript because of the voice check
            log.exception("clone detection failed")
            return None

    clone_task = asyncio.create_task(clone())
    transcript = await stt.transcribe(audio, filename)
    if not transcript:
        clone_task.cancel()
        return None
    ev = await analyzer.analyze_text(TextRequest(text=transcript), input_type=InputType.voice)
    ev.transcript, ev.clone = transcript, await clone_task
    ev.signals.append(Signal(id="voice_transcribed", title="Checked what the voice note says",
                             detail="Transcribed on this computer by the Lebanese speech model; "
                                    "the transcript may contain mistakes.",
                             severity=Severity.info, label=EvidenceLabel.automated_indicator, source="amaan"))
    if ai is not None:  # one AI call that sees the words, the voice check and every rule finding
        ev.ai = await second_opinion(ai, ev, transcript, None, lang, ev.clone)
    return raise_with(ev, ai_signal(ev.ai), clone_signal(ev.clone))
