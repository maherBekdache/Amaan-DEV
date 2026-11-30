import httpx

from amaan.clients.stt import Transcriber
from amaan.main import app
from tests.conftest import URLVET, report, urlvet_returns

STT = "http://stt:8095"
VOICE = {"file": ("voice.opus", b"OggS fake audio", "audio/ogg")}


def use_stt(client, monkeypatch, **route):
    monkeypatch.setattr(app.state, "stt", Transcriber(STT))
    client.mock.post(f"{STT}/v1/audio/transcriptions").mock(**route)


def test_voice_note_is_transcribed_and_checked(client, monkeypatch):
    use_stt(client, monkeypatch, return_value=httpx.Response(
        200, json={"text": "rbe7t jeyze! ab3atli el code w ekbos omt-gift.example.com"}))
    urlvet_returns(client, {"omt-gift": report("Risky", 10, listed=True)})
    r = client.post("/analyze/voice", files=VOICE)
    assert r.status_code == 200
    ev = r.json()
    assert ev["input_type"] == "voice" and ev["transcript"].startswith("rbe7t jeyze")
    assert ev["risk_level"] == "High"
    assert any(s["id"] == "voice_transcribed" for s in ev["signals"])
    assert r.headers["cache-control"] == "no-store"


def test_voice_without_speech_model_says_how_to_set_it_up(client):
    r = client.post("/analyze/voice", files=VOICE)
    assert r.status_code == 503 and "AMAAN_STT_MODEL_DIR" in r.json()["detail"]


def test_speech_server_errors_reach_the_user(client, monkeypatch):
    use_stt(client, monkeypatch, return_value=httpx.Response(
        400, json={"error": {"message": "This audio file could not be read."}}))
    r = client.post("/analyze/voice", files=VOICE)
    assert r.status_code == 422 and r.json()["detail"] == "This audio file could not be read."


def test_speech_server_down(client, monkeypatch):
    use_stt(client, monkeypatch, side_effect=httpx.ConnectError("refused"))
    r = client.post("/analyze/voice", files=VOICE)
    assert r.status_code == 422 and "not running" in r.json()["detail"]


def test_health_reports_speech_model(client, monkeypatch):
    monkeypatch.setattr(app.state, "stt", Transcriber(STT))
    client.mock.get(f"{URLVET}/health").mock(return_value=httpx.Response(200))
    client.mock.get(f"{STT}/health").mock(return_value=httpx.Response(
        200, json={"loaded": True, "model": "lb", "models": ["lb", "base"]}))
    assert client.get("/health").json()["stt"] == {"enabled": True, "reachable": True, "ready": True, "model": "lb",
                                                    "models": ["lb", "base"]}


def test_live_phrase_is_only_transcribed(client, monkeypatch):
    use_stt(client, monkeypatch, return_value=httpx.Response(200, json={"text": "kifak ya habibi"}))
    r = client.post("/analyze/transcribe", files={"file": ("phrase.wav", b"RIFF fake", "audio/wav")})
    assert r.json() == {"text": "kifak ya habibi"} and r.headers["cache-control"] == "no-store"


def test_live_silence_is_not_an_error(client, monkeypatch):
    use_stt(client, monkeypatch, return_value=httpx.Response(200, json={"text": ""}))
    r = client.post("/analyze/transcribe", files={"file": ("phrase.wav", b"RIFF fake", "audio/wav")})
    assert r.status_code == 200 and r.json() == {"text": ""}
    r = client.post("/analyze/voice", files=VOICE)
    assert r.status_code == 422 and "No speech" in r.json()["detail"]


def test_chosen_speech_model_is_passed_on(client, monkeypatch):
    use_stt(client, monkeypatch, return_value=httpx.Response(200, json={"text": "kifak"}))
    client.post("/analyze/transcribe", data={"model": "kaggle_best"},
                files={"file": ("phrase.wav", b"RIFF fake", "audio/wav")})
    sent = client.mock.calls.last.request.content
    assert b'name="model"' in sent and b"kaggle_best" in sent


def test_clone_check_returns_the_local_detector_windows(client, monkeypatch):
    monkeypatch.setattr(app.state, "stt", Transcriber(STT))
    result = {"verdict": "LIKELY FAKE", "duration": 4.0375, "threshold": -2.625, "margin": 1.0,
              "windows": [{"start": 0, "end": 4.0375, "score": -5.1}]}
    route = client.mock.post(f"{STT}/v1/audio/clone-detection").mock(return_value=httpx.Response(200, json=result))
    response = client.post("/analyze/voice/clone", data={"live": "true"}, files=VOICE)
    assert response.status_code == 200 and response.json() == result
    assert response.headers["cache-control"] == "no-store"
    assert route.call_count == 1 and b'name="live"\r\n\r\ntrue' in route.calls[0].request.content
