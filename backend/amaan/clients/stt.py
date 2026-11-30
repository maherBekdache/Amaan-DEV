"""Speech-to-text for voice notes (website uploads and WhatsApp).

Talks to a speech-to-text server running on this computer, using the common
OpenAI-style route POST /v1/audio/transcriptions. The team's Lebanese model is
served by stt/server.py, which scripts/amaan.ps1 starts when AMAAN_STT_MODEL_DIR
is set. Off unless AMAAN_STT_URL is set. Audio never goes to a cloud service:
only local addresses are accepted (hard rule 2), and nothing is written to disk.
"""

from __future__ import annotations

import httpx
from pydantic import ValidationError

from amaan.config import is_local_url
from amaan.schemas import CloneDetection

NOT_SET_UP = "Voice notes can't be transcribed yet: the speech model is not set up (AMAAN_STT_MODEL_DIR in .env)."


class SttError(Exception):
    """Why a voice note was not transcribed, in words the user can act on."""


class NoSpeech(SttError):
    """The audio was fine but nobody spoke (normal for a pause in live mode)."""


class Transcriber:
    def __init__(self, base_url: str | None, model: str = "", timeout_s: float = 300.0, transport=None) -> None:
        self.base_url = (base_url or "").rstrip("/")
        self.model = model
        self.error = "" if not self.base_url or is_local_url(self.base_url) else \
            "AMAAN_STT_URL must point to this computer (audio never leaves it)."
        self._client = httpx.AsyncClient(timeout=timeout_s, trust_env=False, transport=transport)

    @property
    def enabled(self) -> bool:
        return bool(self.base_url) and not self.error

    async def aclose(self) -> None:
        await self._client.aclose()

    async def status(self) -> dict[str, object]:
        """For /health: is it configured, answering, and is the model loaded?"""
        if not self.enabled:
            return {"enabled": False, "reachable": False, "ready": False}
        try:
            r = await self._client.get(f"{self.base_url}/health", timeout=3)
            body = r.json() if r.status_code == 200 else {}
        except (httpx.HTTPError, ValueError):
            body = {}
        return {"enabled": True, "reachable": bool(body), "ready": bool(body.get("loaded")),
                "model": body.get("model"), "models": list(body.get("models") or [])}

    async def transcribe_or_raise(self, audio: bytes, filename: str = "voice.ogg",
                                  content_type: str = "audio/ogg", model: str = "") -> str:
        """model: one of the speech server's models (its folder name); empty = its default."""
        if not self.enabled:
            raise SttError(self.error or NOT_SET_UP)
        if not audio:
            raise SttError("The voice note is empty.")
        model = model or self.model
        data = {"model": model} if model else {}
        try:
            r = await self._client.post(f"{self.base_url}/v1/audio/transcriptions",
                                        files={"file": (filename, audio, content_type)}, data=data)
        except httpx.TimeoutException:
            raise SttError("Transcribing took too long. Try a shorter voice note.") from None
        except httpx.HTTPError:
            raise SttError("The speech-to-text server is not running. Start Amaan again "
                           "(it starts the speech model when AMAAN_STT_MODEL_DIR is set).") from None
        try:
            body = r.json()
        except ValueError:
            body = {}
        if r.status_code >= 400:
            message = (body.get("error") or {}).get("message") if isinstance(body.get("error"), dict) else None
            raise SttError(message or "The voice note could not be transcribed.")
        text = str(body.get("text", "")).strip()
        if not text:
            raise NoSpeech("No speech was heard in this voice note.")
        return text

    async def transcribe(self, audio: bytes, filename: str = "voice.ogg") -> str | None:
        """The transcript, or None when transcription is off or failed."""
        try:
            return await self.transcribe_or_raise(audio, filename)
        except SttError:
            return None

    async def detect_clone(self, audio: bytes, filename: str, content_type: str, live: bool) -> CloneDetection:
        if not self.enabled:
            raise SttError("Clone detection needs Amaan's local speech server.")
        if not audio:
            raise SttError("The voice note is empty.")
        try:
            response = await self._client.post(
                f"{self.base_url}/v1/audio/clone-detection",
                files={"file": (filename, audio, content_type)},
                data={"live": str(live).lower()},
                timeout=10 if live else self._client.timeout,
            )
        except httpx.TimeoutException:
            raise SttError("Clone detection timed out. Try a shorter clip.") from None
        except httpx.HTTPError:
            raise SttError("The local clone detector could not be reached.") from None
        if response.status_code == 404:
            raise SttError("Restart Amaan's local speech server to enable clone detection.")
        if response.is_error:
            try:
                message = response.json()["error"]["message"]
            except (ValueError, KeyError, TypeError):
                message = "This audio could not be checked for cloning."
            raise SttError(message)
        try:
            return CloneDetection.model_validate_json(response.content)
        except ValidationError:
            raise SttError("The local clone detector returned an invalid result.") from None
