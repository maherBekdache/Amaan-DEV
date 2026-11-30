"""POST /analyze/arabizi: Arabizi text -> Arabic script.

engine "ai"    the compact neural model (amaan/data/arabizi_model), English protected in code; falls back to the
               rule-based converter for any sentence whose AI output looks wrong (flagged).
engine "rules" the rule + Lahgtna-lexicon converter, word by word with clickable alternatives.
engine "auto"  (default) "ai" when the model is installed, else "rules".
"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from amaan.arabizi import neural
from amaan.arabizi.converter import get_converter

router = APIRouter()


class ArabiziRequest(BaseModel):
    text: str = Field(max_length=5000)
    engine: Literal["auto", "ai", "rules"] = "auto"


class ArabiziWord(BaseModel):
    src: str
    out: str
    source: str  # lexicon (a Lahgtna word) | rules (spelled by rules) | english (kept Latin)
    alternatives: list[str]


class ArabiziPart(BaseModel):
    text: str
    word: int | None = None  # index into words; None = kept as is (spaces, links, numbers, Arabic)


class Uncertain(BaseModel):
    word: str
    guess: str
    confidence: float


class ArabiziResult(BaseModel):
    arabic: str
    parts: list[ArabiziPart]
    words: list[ArabiziWord]
    engine: Literal["ai", "rules"]
    ai_available: bool
    flags: list[str] = []
    uncertain: list[Uncertain] = []
    confidence: float | None = None


def _rules(text: str) -> ArabiziResult:
    parts, words = get_converter().convert_parts(text)
    return ArabiziResult(arabic="".join(t for t, _ in parts),
                         parts=[ArabiziPart(text=t, word=i) for t, i in parts],
                         words=[ArabiziWord(**w.__dict__) for w in words],
                         engine="rules", ai_available=neural.available())


def _convert(text: str, engine: str) -> ArabiziResult:
    model = neural.get_neural() if engine in ("auto", "ai") else None
    if model is None:
        return _rules(text)
    r = model.convert(text, rules_fallback=lambda s: get_converter().convert(s)[0])
    return ArabiziResult(arabic=r.text, parts=[ArabiziPart(text=r.text)], words=[], engine="ai", ai_available=True,
                         flags=r.flags, uncertain=[Uncertain(**u) for u in r.uncertain], confidence=round(r.confidence, 3))


@router.post("/analyze/arabizi", response_model=ArabiziResult)
async def arabizi(req: ArabiziRequest) -> ArabiziResult:
    """Convert Arabizi (e.g. "yerfa3 ye7ke yel3ab") to Arabic letters ("يرفع يحكي يلعب")."""
    return await run_in_threadpool(_convert, req.text, req.engine)


def warm_up() -> None:
    get_converter()
    neural.get_neural()
