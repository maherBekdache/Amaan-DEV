"""Amaan API. Run with: uvicorn amaan.main:app --host 127.0.0.1 --port 8000"""

from __future__ import annotations

import asyncio
import logging
import secrets
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool

from amaan import __version__
from amaan.ai.intent import IntentRequest, ScamIntent, scam_intent
from amaan.ai.provider import make_provider
from amaan.ai.reasoner import AIOpinion, first_link, second_opinion
from amaan.analyzer import Analyzer
from amaan.api import whatsapp
from amaan.arabizi import api as arabizi_api
from amaan.clients.browser import BrowserClient
from amaan.clients.expander import ExpanderClient
from amaan.clients.stt import NoSpeech, SttError, Transcriber
from amaan.clients.urlvet import UrlVetClient
from amaan.config import get_settings
from amaan.extract.qr import ImageRejected, available_decoders, decode_qr_codes
from amaan.reputation.aggregator import Reputation
from amaan.schemas import (
    CloneDetection,
    Evidence,
    EvidenceLabel,
    ExplainRequest,
    HealthResponse,
    InputType,
    LinkRequest,
    Severity,
    Signal,
    TextRequest,
)

# Privacy: we log events and counts only, never message text, links or images.
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("amaan")
# httpx logs every request URL at INFO, which would include the link being
# checked (URL.vet's ?url=...). Keep it quiet.
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)

settings = get_settings()

CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
       "img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self'; font-src 'self'; "
       "object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")


@asynccontextmanager
async def lifespan(app: FastAPI):
    client = UrlVetClient(settings.urlvet_base_url, settings.urlvet_timeout_s, settings.urlvet_concurrency)
    reputation = Reputation(settings)
    reputation.start()
    app.state.urlvet = client
    app.state.reputation = reputation
    expander = ExpanderClient(settings.expander_socket, settings.expander_timeout_s)
    ai = make_provider(settings)
    stt = Transcriber(settings.stt_url, settings.stt_model)
    browser = BrowserClient(settings.browser_socket)
    app.state.expander = expander
    app.state.browser = browser
    app.state.analyzer = Analyzer(settings, client, reputation, expander, browser)
    app.state.ai = ai
    app.state.stt = stt
    if stt.error:
        log.warning(stt.error)
    asyncio.get_running_loop().run_in_executor(None, arabizi_api.warm_up)  # load the Arabizi lexicon in the background
    log.info("Amaan %s started; URL.vet at %s", __version__, settings.urlvet_base_url)
    yield
    # Close what was opened here (tests may swap the objects on app.state).
    await client.aclose()
    await reputation.aclose()
    await expander.aclose()
    await browser.aclose()
    await stt.aclose()
    if ai:
        await ai.aclose()


app = FastAPI(title="Amaan", version=__version__, lifespan=lifespan,
              docs_url="/api/docs", redoc_url=None, openapi_url="/api/openapi.json")
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_methods=["GET", "POST"],
                   allow_headers=["Content-Type"], allow_credentials=False)


GATEWAY_PATHS = ("/gateway/health", "/gateway/analyze/link", "/gateway/whatsapp", "/gateway/ai/explain")


def _host_allowed(host_header: str) -> bool:
    """Host-header allowlist (blocks DNS-rebinding attacks from websites)."""
    host = host_header.rsplit(":", 1)[0] if not host_header.startswith("[") else host_header.split("]")[0] + "]"
    host = host.lower()
    for allowed in settings.allowed_hosts:
        if allowed == "*" or host == allowed or (allowed.startswith("*.") and host.endswith(allowed[1:])):
            return True
    return False


def _gateway_ok(request: Request) -> bool:
    """The phone app: allowed from the network only with the pairing token."""
    token = settings.phone_token
    auth = request.headers.get("authorization", "")
    return bool(token) and request.url.path in GATEWAY_PATHS and secrets.compare_digest(auth, f"Bearer {token}")


@app.middleware("http")
async def guard(request: Request, call_next):
    gateway = request.url.path in GATEWAY_PATHS
    if gateway and request.method == "OPTIONS":  # CORS preflight from the app's web build
        return Response(status_code=204, headers={
            "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST",
            "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Max-Age": "600"})
    if gateway:
        if not _gateway_ok(request):
            return JSONResponse({"detail": "Pair this app with Amaan first (missing or wrong token)."}, status_code=401,
                                headers={"Access-Control-Allow-Origin": "*"})
    elif not _host_allowed(request.headers.get("host", "")):
        return JSONResponse({"detail": "Invalid host header"}, status_code=400)
    # Reject oversized bodies before they are read or spooled to disk.
    limit = settings.max_import_bytes if request.url.path == "/import/chat" else settings.max_upload_bytes
    length = request.headers.get("content-length")
    if length and length.isdigit() and int(length) > limit + 64 * 1024:
        return JSONResponse({"detail": f"Upload too large (max {limit // (1024 * 1024)} MB)."}, status_code=413)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Permissions-Policy"] = "camera=(self), microphone=(self), geolocation=()"
    response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
    if gateway:
        response.headers["Access-Control-Allow-Origin"] = "*"
    if request.url.path.startswith(("/analyze", "/health", "/whatsapp", "/import", "/ai", "/gateway", "/phone")):
        response.headers["Cache-Control"] = "no-store"
    else:
        response.headers["Content-Security-Policy"] = CSP
    return response


@app.get("/health", response_model=HealthResponse)
async def health(request: Request) -> HealthResponse:
    st = request.app.state
    uv = await st.urlvet.health()
    ai = {"available": await st.ai.available() if st.ai else False,
          "model": st.ai.model if st.ai else None, "provider": st.ai.name if st.ai else None}
    return HealthResponse(status="ok", version=__version__, urlvet=uv,
                          qr_decoders=available_decoders(settings.wechat_model_dir), ai=ai,
                          expander={"enabled": st.expander.enabled, "reachable": await st.expander.reachable()},
                          browser={"enabled": st.browser.enabled, "reachable": await st.browser.reachable()},
                          stt=await st.stt.status())


@app.post("/analyze/text", response_model=Evidence)
async def analyze_text(req: TextRequest, request: Request) -> Evidence:
    if not (req.text.strip() or (req.html or "").strip() or (req.uri_list or "").strip()):
        raise HTTPException(400, "Nothing to analyze: send text, html or uri_list.")
    return await request.app.state.analyzer.analyze_text(req)


@app.post("/analyze/image", response_model=Evidence)
async def analyze_image(request: Request, file: UploadFile = File(...),
                        source: str = Form("image")) -> Evidence:
    input_type = InputType.camera if source == "camera" else InputType.image
    try:
        data = await file.read(settings.max_upload_bytes + 1)
        if len(data) > settings.max_upload_bytes:
            raise HTTPException(413, f"Image too large (max {settings.max_upload_bytes // (1024 * 1024)} MB).")
        try:
            qr = await run_in_threadpool(
                decode_qr_codes, data, max_pixels=settings.max_image_pixels,
                max_codes=settings.max_qr_codes_per_image, model_dir=settings.wechat_model_dir,
            )
        except ImageRejected as e:
            raise HTTPException(415, str(e)) from None
    finally:
        # Closing the UploadFile deletes any temporary file it spooled to disk.
        await file.close()
        data = b""
    return await request.app.state.analyzer.analyze_qr(qr, input_type)


async def _read_audio_upload(file: UploadFile) -> tuple[bytes, str, str]:
    try:
        data = await file.read(settings.max_upload_bytes + 1)
        if len(data) > settings.max_upload_bytes:
            raise HTTPException(413, f"Voice note too large (max {settings.max_upload_bytes // (1024 * 1024)} MB).")
        name = (file.filename or "voice.ogg")[-80:]
        return data, name, file.content_type or "application/octet-stream"
    finally:
        await file.close()


async def _transcribe_upload(request: Request, file: UploadFile, model: str = "") -> str:
    data, name, content_type = await _read_audio_upload(file)
    try:
        return await request.app.state.stt.transcribe_or_raise(data, name, content_type, model[:100])
    except NoSpeech:
        raise
    except SttError as e:
        raise HTTPException(503 if not request.app.state.stt.enabled else 422, str(e)) from None


@app.post("/analyze/voice/clone", response_model=CloneDetection)
async def analyze_clone(request: Request, file: UploadFile = File(...), live: bool = Form(False)) -> CloneDetection:
    data, name, content_type = await _read_audio_upload(file)
    try:
        return await request.app.state.stt.detect_clone(data, name, content_type, live)
    except SttError as e:
        raise HTTPException(503 if not request.app.state.stt.enabled else 422, str(e)) from None


@app.post("/analyze/transcribe")
async def transcribe_phrase(request: Request, file: UploadFile = File(...), model: str = Form("")) -> dict:
    """Live mode: one spoken phrase from the microphone -> its text (no scam check here)."""
    try:
        return {"text": await _transcribe_upload(request, file, model)}
    except NoSpeech:
        return {"text": ""}


@app.post("/analyze/voice", response_model=Evidence)
async def analyze_voice(request: Request, file: UploadFile = File(...), model: str = Form("")) -> Evidence:
    """Transcribe a voice note with the local speech model, then check what it says like a message."""
    try:
        transcript = await _transcribe_upload(request, file, model)
    except NoSpeech as e:
        raise HTTPException(422, str(e)) from None
    ev = await request.app.state.analyzer.analyze_text(TextRequest(text=transcript), input_type=InputType.voice)
    ev.transcript = transcript
    ev.signals.append(Signal(id="voice_transcribed", title="Checked what the voice note says",
                             detail="Transcribed on this computer by the Lebanese speech model; "
                                    "the transcript may contain mistakes.",
                             severity=Severity.info, label=EvidenceLabel.automated_indicator, source="amaan"))
    return ev


# --- phone app (hybrid mode) ---------------------------------------------------
# The phone analyzes messages and QR codes itself and sends only links here.
# /gateway/* is reachable from the local network only when the phone gateway is
# enabled (start-everything.bat / -Phone) and only with the pairing token.


@app.get("/gateway/health")
async def gateway_health(request: Request) -> dict:
    st = request.app.state
    uv = await st.urlvet.health()
    return {"status": "ok", "version": __version__, "link_sandbox": bool(uv.get("reachable")),
            "ai": bool(st.ai and await st.ai.available())}


@app.post("/gateway/analyze/link", response_model=Evidence)
@app.post("/analyze/link", response_model=Evidence, include_in_schema=False)  # same, from this computer
async def analyze_link(req: LinkRequest, request: Request) -> Evidence:
    """Only links are sent here, never the message or image."""
    if not any(u.strip() for u in req.urls):
        raise HTTPException(400, "Send at least one link.")
    return await request.app.state.analyzer.analyze_links(req.urls)


@app.get("/phone/pairing")
async def phone_pairing() -> dict:
    """For the laptop screen only (host check): what the 'Connect phone' QR contains."""
    if not (settings.phone_token and settings.phone_url):
        return {"enabled": False, "message": "Start Amaan with start-everything.bat (or 'up -Phone') to connect a phone."}
    return {"enabled": True, "server": settings.phone_url, "token": settings.phone_token,
            "pair_uri": f"amaan://pair?server={settings.phone_url}&token={settings.phone_token}"}


@app.post("/ai/explain", response_model=AIOpinion)
@app.post("/gateway/ai/explain", response_model=AIOpinion, include_in_schema=False)  # phone: evidence only, no text
async def ai_explain(req: ExplainRequest, request: Request) -> AIOpinion:
    """AI summary of a result. The expansion worker follows the first link in its sandbox first."""
    st = request.app.state
    if request.url.path.startswith("/gateway"):
        req.text = None  # the phone keeps messages on the phone
    if not st.ai:
        return AIOpinion(available=False, message="AI is turned off (AMAAN_AI_ENABLED=0).")
    page = None
    link = first_link(req.evidence)
    if req.open_page and link and st.expander.enabled:
        page = await st.expander.expand(link if "://" in link else "http://" + link)
        seen = st.browser.cached(link if "://" in link else "http://" + link)
        if seen and seen.status == "ok":  # the browser sandbox already opened it during the check
            page = seen
    return await second_opinion(st.ai, req.evidence, req.text, page, req.lang, req.clone)


@app.post("/ai/intent", response_model=ScamIntent)  # live mode only; voice notes use /ai/explain
async def ai_intent(req: IntentRequest, request: Request) -> ScamIntent:
    """AI estimate of how likely a message (e.g. a voice-note transcript) is a scam, with reasons."""
    return await scam_intent(request.app.state.ai, req.text, req.lang)


app.include_router(whatsapp.router)
app.include_router(arabizi_api.router)


# --- built frontend (production / Docker) ------------------------------------
_dist = Path(settings.frontend_dist) if settings.frontend_dist else None
if _dist and (_dist / "index.html").exists():
    app.mount("/assets", StaticFiles(directory=_dist / "assets"), name="assets")
    if (_dist / "examples").exists():  # built-in demo examples (safe, bundled with the app)
        app.mount("/examples", StaticFiles(directory=_dist / "examples"), name="examples")

    @app.get("/", include_in_schema=False)
    async def index() -> FileResponse:
        return FileResponse(_dist / "index.html")
