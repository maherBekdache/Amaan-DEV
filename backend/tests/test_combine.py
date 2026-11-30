"""The verdict, the AI's percentage and its colour must agree with what the AI wrote (the 'green under a
warning' bug), and the AI / cloned-voice checks may raise a verdict but never lower it (D21)."""

import io
import json
import zipfile
from datetime import datetime, timezone

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from amaan.ai.consistency import sounds_worried
from amaan.ai.intent import SCHEMA as INTENT_SCHEMA
from amaan.ai.intent import _clip as clip_intent
from amaan.ai.reasoner import SCHEMA as SUMMARY_SCHEMA
from amaan.ai.reasoner import VOICE_SCHEMA, build_prompt
from amaan.ai.reasoner import _clip as clip_summary
from amaan.ai.reasoner import language_rule
from amaan.api import whatsapp as wa_api
from amaan.clients.stt import Transcriber
from amaan.config import get_settings
from amaan.main import app
from amaan.schemas import AIOpinion, CloneDetection, Evidence, InputType, RiskLevel
from amaan.scoring.combine import ai_signal, clone_signal, raise_with

S = get_settings()
STT = "http://stt:8095"
OLLAMA = "http://ollama.test:11434"


# --- the AI's words decide its label ----------------------------------------------------


@pytest.mark.parametrize("text", [
    "The caller asks you to send money by OMT. Be careful and call your cousin first.",
    "This could be a scam: verify with the person before you pay.",
    "It looks somewhat suspicious because the number is new.",
    "There are a few red flags here.",
    "Don't send the code to anyone.",
    "احذر: قد تكون هذه محاولة احتيال، تحقق من الشخص أولاً.",
])
def test_worried_summaries_are_detected(text):
    assert sounds_worried(text)


@pytest.mark.parametrize("text", [
    "A friend is asking about dinner plans. Nothing suspicious.",
    "Ordinary family chat; there are no red flags.",
    "The message is not a scam and does not ask for money.",
    "صديق يسأل عن موعد العشاء، ولا يوجد أي احتيال.",
    "",
])
def test_calm_summaries_stay_calm(text):
    assert not sounds_worried(text)


def test_schemas_write_words_before_the_label():
    assert list(SUMMARY_SCHEMA["properties"])[-1] == "risk"
    for schema in (INTENT_SCHEMA, VOICE_SCHEMA):
        order = list(schema["properties"])
        assert order.index("summary") < order.index("verdict") < order.index("scam_probability")


def test_ai_summary_cannot_be_green_under_a_warning():
    out = clip_summary({"risk": "low", "summary": "This might be a scam, be careful.", "red_flags": [], "advice": "x"})
    assert out["risk"] == "medium"
    calm = clip_summary({"risk": "low", "summary": "A normal message from a shop.", "red_flags": [], "advice": "x"})
    assert calm["risk"] == "low"


@pytest.mark.parametrize("answer,verdict,p", [
    ({"verdict": "not_scam", "scam_probability": 12, "summary": "Be careful: the sender wants money urgently."},
     "suspicious", 35),  # worried words lift a green answer into amber
    ({"verdict": "scam", "scam_probability": 20, "summary": "Classic code theft."}, "scam", 70),  # number follows verdict
    ({"verdict": "not_scam", "scam_probability": 55, "summary": "Hard to say."}, "suspicious", 55),  # more cautious wins
    ({"verdict": "not_scam", "scam_probability": 5, "summary": "Ordinary chat about lunch."}, "not_scam", 5),
])
def test_intent_percentage_colour_and_words_agree(answer, verdict, p):
    out = clip_intent({"reasons": [], "scam_type": "other", **answer})
    assert (out["verdict"], out["scam_probability"]) == (verdict, p)
    # The merged voice-note card follows the same rules, and its risk colour comes from the same verdict.
    card = clip_summary({"red_flags": [], "advice": "", "scam_type": "other", **answer}, voice=True)
    assert (card["scam_verdict"], card["scam_probability"]) == (verdict, p)
    assert card["risk"] == {"scam": "high", "suspicious": "medium", "not_scam": "low"}[verdict]


def test_voice_prompt_gets_the_clone_check_and_the_transcript():
    ev = _ev(RiskLevel.low)
    fake = CloneDetection(verdict="LIKELY FAKE", duration=4, threshold=0.5, margin=0.2, windows=[])
    prompt = build_prompt(ev, "ab3atli 100 dollar", None, True, fake, voice=True)
    assert "Cloned-voice check: likely synthetic" in prompt
    assert "transcript" in prompt and "<untrusted>\nab3atli 100 dollar\n</untrusted>" in prompt
    # A model that may not read messages still gets the voice check, never the words.
    remote = build_prompt(ev, "ab3atli 100 dollar", None, False, fake, voice=True)
    assert "likely synthetic" in remote and "ab3atli" not in remote


def test_arabic_answers_are_requested_only_in_arabic():
    assert language_rule("en", "summary") == ""
    assert "Arabic" in language_rule("ar", "summary")


# --- AI / voice signals raise, never lower ----------------------------------------------


def _ev(level: RiskLevel) -> Evidence:
    return Evidence(input_type=InputType.voice, analyzed_at=datetime.now(timezone.utc), items=[], signals=[],
                    risk_level=level, complete=True, explanation="")


def _voice(verdict: str, p: int) -> AIOpinion:
    return AIOpinion(available=True, scam_verdict=verdict, scam_probability=p, summary="Asks for money by OMT.")


def test_ai_raises_the_verdict_with_a_labelled_reason():
    ev = raise_with(_ev(RiskLevel.low), ai_signal(_voice("suspicious", 50)))
    assert ev.risk_level is RiskLevel.medium
    assert ev.signals[0].id == "ai_scam_intent" and ev.signals[0].label.value == "automated_indicator"
    assert raise_with(_ev(RiskLevel.medium), ai_signal(_voice("scam", 90))).risk_level is RiskLevel.high
    summary = AIOpinion(available=True, risk="medium", summary="Be careful.")
    assert raise_with(_ev(RiskLevel.low), ai_signal(summary)).signals[0].id == "ai_summary"


def test_ai_never_lowers_the_verdict():
    assert ai_signal(_voice("not_scam", 3)) is None
    assert ai_signal(AIOpinion(available=True, risk="low")) is None
    assert raise_with(_ev(RiskLevel.high), ai_signal(_voice("not_scam", 3))).risk_level is RiskLevel.high
    assert ai_signal(AIOpinion(available=False)) is None


def test_cloned_voice_raises_to_be_careful():
    fake = CloneDetection(verdict="LIKELY FAKE", duration=4, threshold=0.5, margin=0.2, windows=[])
    real = fake.model_copy(update={"verdict": "LIKELY REAL"})
    assert clone_signal(real) is None
    assert raise_with(_ev(RiskLevel.low), clone_signal(fake)).risk_level is RiskLevel.medium


# --- WhatsApp voice notes: live and from a chat export ----------------------------------


@pytest.fixture
def client(monkeypatch):
    from amaan.ai.provider import OllamaProvider

    monkeypatch.setattr(S, "bridge_token", "secret-token")
    wa_api._alerts.clear()
    with respx.mock(assert_all_called=False) as mock:
        mock.route(host="testserver").pass_through()
        mock.get(f"{S.urlvet_base_url}/api/v1/analyze").mock(side_effect=httpx.ConnectError("off"))
        with TestClient(app) as c:
            monkeypatch.setattr(app.state, "stt", Transcriber(STT))
            monkeypatch.setattr(app.state, "ai", OllamaProvider(OLLAMA, "qwen2.5:3b"))
            mock.get(f"{OLLAMA}/api/tags").mock(return_value=httpx.Response(200, json={"models": [{"name": "qwen2.5:3b"}]}))
            c.mock = mock
            yield c


def speech(client, text: str, clone: str = "LIKELY REAL", verdict: str = "suspicious", p: int = 60):
    client.mock.post(f"{STT}/v1/audio/transcriptions").mock(return_value=httpx.Response(200, json={"text": text}))
    client.mock.post(f"{STT}/v1/audio/clone-detection").mock(return_value=httpx.Response(200, json={
        "verdict": clone, "duration": 5.0, "threshold": 0.5, "margin": 0.1, "windows": []}))
    answer = {"summary": "A new number asks you to send money. Be careful.", "red_flags": ["asks for money"],
              "advice": "Call your cousin on his usual number.",
              "verdict": verdict, "scam_type": "money_request", "scam_probability": p}
    return client.mock.post(f"{OLLAMA}/api/chat").mock(
        return_value=httpx.Response(200, json={"message": {"content": json.dumps(answer)}}))


def test_live_voice_note_gets_one_ai_card_with_the_clone_check(client):
    # Words alone look harmless to the rules; the AI and the voice check raise it.
    route = speech(client, "ahla, ana ibn 3ammak, 3ande raqam jdid. fik tba3atle 100 dollar?", clone="LIKELY FAKE")
    r = client.post("/whatsapp/ingest", headers={"X-Bridge-Token": "secret-token"},
                    data={"kind": "voice", "chat_id": "96170123456@s.whatsapp.net"},
                    files={"file": ("voice.ogg", b"OggS fake audio", "audio/ogg")})
    assert r.json() == {"stored": True, "risk_level": "Medium"}
    ev = client.get("/whatsapp/alerts").json()[0]["evidence"]
    ids = [s["id"] for s in ev["signals"]]
    assert "ai_scam_intent" in ids and "voice_clone" in ids and "voice_transcribed" in ids
    assert ev["ai"]["scam_probability"] == 60 and ev["ai"]["risk"] == "medium" and ev["ai"]["voice_checked"]
    assert ev["clone"]["verdict"] == "LIKELY FAKE" and ev["transcript"].startswith("ahla")
    assert route.call_count == 1  # one AI call per voice note
    prompt = json.loads(route.calls.last.request.content)["messages"][1]["content"]
    assert "likely synthetic" in prompt and "ibn 3ammak" in prompt


def test_live_voice_note_still_works_without_the_ai(client):
    client.mock.get(f"{OLLAMA}/api/tags").mock(side_effect=httpx.ConnectError("off"))
    client.mock.post(f"{STT}/v1/audio/transcriptions").mock(
        return_value=httpx.Response(200, json={"text": "rbe7t jeyze! ab3atli el code"}))
    client.mock.post(f"{STT}/v1/audio/clone-detection").mock(return_value=httpx.Response(404))
    r = client.post("/whatsapp/ingest", headers={"X-Bridge-Token": "secret-token"},
                    data={"kind": "voice", "chat_id": "96170123456@s.whatsapp.net"},
                    files={"file": ("voice.ogg", b"OggS fake audio", "audio/ogg")})
    assert r.json()["stored"] and r.json()["risk_level"] in ("Medium", "High")


def _zip(files: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for name, data in files.items():
            z.writestr(name, data)
    return buf.getvalue()


CHAT = "12/10/2026, 14:05 - Ali: kifak?\n12/10/2026, 14:06 - +44 7700 900123: PTT-20261012-WA0001.opus (file attached)\n"


def test_chat_export_voice_notes_are_transcribed_and_checked(client):
    route = speech(client, "ana men el bank, ab3atli el code yalli wesslak", verdict="scam", p=92)
    data = _zip({"WhatsApp Chat with Ali.txt": CHAT.encode(), "PTT-20261012-WA0001.opus": b"OggS fake audio"})
    rep = client.post("/import/chat", files={"file": ("chat.zip", data, "application/zip")}, data={"lang": "ar"}).json()
    assert rep["voice_checked"] == 1 and rep["risk_level"] == "High"
    f = next(f for f in rep["findings"] if f["attachment"] == "PTT-20261012-WA0001.opus")
    assert f["sender"] == "+44 7700 900123" and f["text"].startswith("🎤 ana men el bank")
    assert f["evidence"]["ai"]["scam_verdict"] == "scam"
    assert "Arabic" in json.loads(route.calls.last.request.content)["messages"][0]["content"]


def test_chat_export_voice_notes_without_speech_model(client, monkeypatch):
    monkeypatch.setattr(app.state, "stt", Transcriber(None))
    data = _zip({"_chat.txt": CHAT.encode(), "PTT-20261012-WA0001.opus": b"OggS fake audio"})
    rep = client.post("/import/chat", files={"file": ("chat.zip", data, "application/zip")}).json()
    assert rep["voice_checked"] == 0 and any("AMAAN_STT_MODEL_DIR" in w for w in rep["warnings"])
