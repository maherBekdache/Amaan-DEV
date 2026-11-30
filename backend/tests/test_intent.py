import json

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from amaan.ai.intent import scam_intent, verdict_for
from amaan.ai.provider import OllamaProvider

OLLAMA = "http://ollama.test:11434"
TAGS = {"models": [{"name": "qwen3:4b-instruct"}]}


def ollama_answers(mock, answer: dict):
    mock.get(f"{OLLAMA}/api/tags").mock(return_value=httpx.Response(200, json=TAGS))
    return mock.post(f"{OLLAMA}/api/chat").mock(
        return_value=httpx.Response(200, json={"message": {"content": json.dumps(answer)}}))


@pytest.fixture
def client(monkeypatch):
    from amaan.main import app

    with respx.mock(assert_all_called=False) as mock:
        mock.route(host="testserver").pass_through()
        with TestClient(app) as c:
            monkeypatch.setattr(app.state, "ai", OllamaProvider(OLLAMA, "qwen3:4b-instruct"))
            c.mock = mock
            yield c


def test_intent_gives_percentage_and_reasons(client):
    route = ollama_answers(client.mock, {"reasons": ["asks for the WhatsApp code"], "summary": "Wants your code.",
                                         "scam_type": "verification_code", "scam_probability": 93})
    r = client.post("/ai/intent", json={"text": "ab3atli el code yalla"})
    body = r.json()
    assert body["available"] and body["scam_probability"] == 93 and body["verdict"] == "scam"
    assert body["reasons"] == ["asks for the WhatsApp code"] and body["scam_type"] == "verification_code"
    sent = json.loads(route.calls.last.request.content)
    assert "<untrusted>\nab3atli el code yalla\n</untrusted>" in sent["messages"][1]["content"]
    assert list(sent["format"]["properties"])[0] == "reasons"  # reasons before the number
    assert r.headers["cache-control"] == "no-store"


def test_intent_output_is_clipped(client):
    ollama_answers(client.mock, {"reasons": ["x" * 500] * 9, "summary": "ok", "scam_type": "made_up",
                                 "scam_probability": 400})
    body = client.post("/ai/intent", json={"text": "hello"}).json()
    assert body["scam_probability"] == 100 and body["scam_type"] == "other"
    assert len(body["reasons"]) == 4 and all(len(x) <= 160 for x in body["reasons"])


def test_intent_without_ollama_explains_setup(client):
    client.mock.get(f"{OLLAMA}/api/tags").mock(side_effect=httpx.ConnectError("off"))
    body = client.post("/ai/intent", json={"text": "hello"}).json()
    assert body["available"] is False and "ollama pull" in body["message"]


@respx.mock
async def test_remote_model_never_reads_the_text():
    p = OllamaProvider("https://cloud.example.com", "m", may_read_messages=False)
    r = await scam_intent(p, "secret message")
    assert r.available is False and not respx.calls


def test_verdict_bands():
    assert [verdict_for(p) for p in (0, 34, 35, 69, 70, 100)] == \
        ["not_scam", "not_scam", "suspicious", "suspicious", "scam", "scam"]
