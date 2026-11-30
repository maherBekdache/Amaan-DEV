"""Amaan speech-to-text: the team's Lebanese code-switch Whisper model behind an OpenAI-style route.

    python server.py --model "C:\\path\\to\\turbo_cs_latin_lora" [--extra "C:\\path\\to\\kaggle_best"] [--port 8095]

Routes: GET /health, POST /v1/audio/transcriptions (multipart "file", optional "model" = a model
folder's name; returns {"text": ...}). --model is the default; each --extra adds a model the website
can switch to. Only one model is on the GPU at a time (switching takes a few seconds).
Started by scripts/amaan.ps1 when AMAAN_STT_MODEL_DIR is set in .env. Listens on this computer only;
audio is decoded in memory (a temporary file only for formats that need seeking, deleted right away)
and nothing is logged except durations.
"""

from __future__ import annotations

import argparse
import asyncio
import gc
import logging
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
from pathlib import Path

import numpy as np
import uvicorn
from fastapi import FastAPI, File, Form, UploadFile
from fastapi.responses import JSONResponse

from decoding import transcribe_batch

SR = 16000
WINDOW_S = 30  # Whisper hears at most 30 s at a time
BATCH = 2  # small batches keep the GPU memory peak low (the AI model shares the 6 GB GPU)

parser = argparse.ArgumentParser()
parser.add_argument("--model", default=os.environ.get("AMAAN_STT_MODEL_DIR", ""))
parser.add_argument("--extra", action="append", default=[], help="another model folder to offer")
parser.add_argument("--host", default="127.0.0.1")
parser.add_argument("--port", type=int, default=int(os.environ.get("AMAAN_STT_PORT", "8095")))
parser.add_argument("--max-seconds", type=int, default=int(os.environ.get("AMAAN_STT_MAX_SECONDS", "900")))
args = parser.parse_args()

MODEL_DIR = Path(args.model)
# name (the folder's name) -> folder; the first one is the default
MODELS = {p.name: p for p in [MODEL_DIR, *(Path(e) for e in args.extra if e.strip())]
          if p == MODEL_DIR or (p / "config.json").exists()}
DEFAULT = MODEL_DIR.name
FFMPEG = shutil.which("ffmpeg")

_model = None  # (name, processor, model, device, dtype): the one model on the GPU
_load_error = ""
_loaded = threading.Event()  # the default model's first load finished (or failed)
_gpu = threading.Lock()  # one transcription or model switch at a time


def _load(name: str) -> None:
    """Put model `name` on the GPU, unloading the previous one first. Call with _gpu held."""
    global _model
    import torch
    from transformers import WhisperForConditionalGeneration, WhisperProcessor

    if _model and _model[0] == name:
        return
    if _model:
        # Free the old model completely before loading the next: on a 6 GB GPU shared with the
        # AI model, two speech models at once would push the AI out of GPU memory (very slow).
        _model = None
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.float16 if device == "cuda" else torch.float32
    t0 = time.time()
    path = MODELS[name]
    processor = WhisperProcessor.from_pretrained(path, language="Arabic", task="transcribe")
    model = WhisperForConditionalGeneration.from_pretrained(path, torch_dtype=dtype, attn_implementation="sdpa")
    model.generation_config.forced_decoder_ids = None
    model.to(device).eval()
    _model = (name, processor, model, device, dtype)
    print(f"Model {name} loaded on {device} in {time.time() - t0:.0f} s", flush=True)


def load_model() -> None:
    global _load_error
    try:
        with _gpu:
            _load(DEFAULT)
    except Exception as e:  # shown in /health and in every request until fixed
        _load_error = f"Could not load the speech model from {MODEL_DIR}: {e}"
        print(_load_error, flush=True)
    finally:
        _loaded.set()


class AudioError(Exception):
    pass


def _ffmpeg(data: bytes, source: str) -> np.ndarray:
    stdin = {"input": data} if source == "pipe:0" else {"stdin": subprocess.DEVNULL}
    out = subprocess.run([FFMPEG, "-hide_banner", "-loglevel", "error", "-i", source, "-vn",
                          "-f", "f32le", "-ac", "1", "-ar", str(SR), "pipe:1"],
                         capture_output=True, timeout=120, **stdin)
    if out.returncode != 0 or not out.stdout:
        raise AudioError("ffmpeg could not read it")
    return np.frombuffer(out.stdout, dtype=np.float32)


def decode(data: bytes, suffix: str) -> np.ndarray:
    """Any audio file -> float32 mono 16 kHz."""
    if FFMPEG:
        try:
            return _ffmpeg(data, "pipe:0")
        except AudioError:
            pass
        # M4A/MP4 from phones often keep their index at the end and can't be read from a pipe.
        fd, path = tempfile.mkstemp(suffix=suffix or ".bin")
        try:
            with os.fdopen(fd, "wb") as f:
                f.write(data)
            return _ffmpeg(data, path)
        finally:
            os.remove(path)
    import io

    import soundfile as sf

    try:
        audio, sr = sf.read(io.BytesIO(data), dtype="float32", always_2d=True)
    except Exception:
        raise AudioError("unsupported format") from None
    audio = audio.mean(1)
    if sr != SR:
        audio = np.interp(np.linspace(0, len(audio), int(len(audio) * SR / sr), endpoint=False),
                          np.arange(len(audio)), audio).astype(np.float32)
    return audio


def windows(audio: np.ndarray) -> list[np.ndarray]:
    """Split into <= 30 s windows, cutting at the quietest 100 ms of each window's last 6 s (not mid-word)."""
    out, start, frame = [], 0, SR // 10
    while len(audio) - start > WINDOW_S * SR:
        tail = audio[start + (WINDOW_S - 6) * SR:start + WINDOW_S * SR]
        n = len(tail) // frame
        energy = (tail[:n * frame].reshape(n, frame) ** 2).mean(1)
        cut = start + (WINDOW_S - 6) * SR + int(energy.argmin()) * frame + frame // 2
        out.append(audio[start:cut])
        start = cut
    out.append(audio[start:])
    return [w for w in out if len(w) >= SR * 0.3]


# Whisper "hears" these subtitle credits and outro lines in silence or noise (they fill its training data).
HALLUCINATIONS = ["ترجمة نانسي قنقر", "نانسي قنقر", "اشتركوا في القناة", "اشترك في القناة", "شكرا للمشاهدة",
                  "شكرا على المشاهدة", "سبحان الله وبحمده", "موسيقى", "thanks for watching", "subscribe"]
_PUNCT = re.compile(r"[\s\.\,\!\?،؟۔…\-\"'«»()\[\]]+")


def is_hallucination(text: str) -> bool:
    """True when the whole window is only a known filler line (real speech that contains one is kept)."""
    t = _PUNCT.sub(" ", text).strip().lower()
    return any(t == h or t == h + " " + h for h in HALLUCINATIONS) or not t


def has_speech(window: np.ndarray, frame: int = SR // 50, threshold: float = 0.004) -> bool:
    """At least ~0.2 s of 20 ms frames louder than near-silence; skips silent windows Whisper would invent text for."""
    n = len(window) // frame
    if n == 0:
        return False
    rms = np.sqrt((window[:n * frame].reshape(n, frame) ** 2).mean(1))
    return int((rms > threshold).sum()) >= 10


def transcribe(audio: np.ndarray, name: str = DEFAULT) -> str:
    _loaded.wait()
    if _load_error:
        raise RuntimeError(_load_error)
    parts = [w for w in windows(audio) if has_speech(w)]
    texts = []
    for i in range(0, len(parts), BATCH):
        with _gpu:
            _load(name)  # no-op unless the website switched models
            _, processor, model, device, dtype = _model
            for text, how in transcribe_batch(model, processor, parts[i:i + BATCH], device, dtype):
                if how != "greedy":
                    print(f"loop guard: {how}", flush=True)
                if not is_hallucination(text):
                    texts.append(text)
    _release_cache()
    return " ".join(texts)


def _release_cache() -> None:
    """Hand the scratch memory of this transcription back to the GPU, so the AI model keeps its share."""
    import torch

    if torch.cuda.is_available():
        with _gpu:
            torch.cuda.empty_cache()


def error(status: int, message: str) -> JSONResponse:
    return JSONResponse({"error": {"message": message}}, status_code=status)


app = FastAPI(title="Amaan speech-to-text", docs_url=None, redoc_url=None, openapi_url=None)


@app.get("/health")
def health() -> dict:
    return {"status": "error" if _load_error else "ok", "model": DEFAULT, "models": list(MODELS),
            "on_gpu": _model[0] if _model else None, "loaded": _loaded.is_set() and not _load_error,
            "error": _load_error or None, "ffmpeg": bool(FFMPEG)}


@app.post("/v1/audio/transcriptions")
async def transcriptions(file: UploadFile = File(...), model: str = Form(""), language: str = Form("")):
    name = model or DEFAULT
    if name not in MODELS:
        await file.close()
        return error(400, f"Unknown speech model '{name}'. Available: {', '.join(MODELS)}.")
    try:
        data = await file.read()
        suffix = Path(file.filename or "").suffix.lower()[:8]
    finally:
        await file.close()
    try:
        audio = await asyncio.to_thread(decode, data, suffix)
    except AudioError:
        return error(400, "This audio file could not be read. Use a voice note (OPUS/OGG), M4A, MP3 or WAV.")
    finally:
        data = b""
    seconds = len(audio) / SR
    if seconds < 0.3:
        return error(400, "The voice note is empty.")
    if seconds > args.max_seconds:
        return error(413, f"The voice note is too long (max {args.max_seconds // 60} minutes).")
    t0 = time.time()
    try:
        text = await asyncio.to_thread(transcribe, audio, name)
    except RuntimeError as e:
        return error(503, str(e))
    print(f"transcribed {seconds:.1f} s of audio with {name} in {time.time() - t0:.1f} s", flush=True)
    return {"text": text, "duration": round(seconds, 1), "language": "ar", "model": name}


@app.post("/v1/audio/clone-detection")
async def clone_detection(file: UploadFile = File(...), live: bool = Form(False)):
    try:
        data = await file.read()
        suffix = Path(file.filename or "").suffix.lower()[:8]
    finally:
        await file.close()
    try:
        audio = await asyncio.to_thread(decode, data, suffix)
    except (AudioError, subprocess.TimeoutExpired):
        return error(400, "This audio file could not be read for clone detection.")
    finally:
        data = b""
    if len(audio) / SR > args.max_seconds:
        return error(413, f"The voice note is too long (max {args.max_seconds // 60} minutes).")
    try:
        from clone_detection import detect_clone

        return await asyncio.to_thread(detect_clone, audio, live)
    except (ImportError, FileNotFoundError):
        return error(503, "Clone detection needs the ONNX model and the speech server dependencies.")
    except Exception:
        logging.getLogger(__name__).exception("Clone detection failed")
        return error(503, "The voice clone detector could not score this audio.")


if __name__ == "__main__":
    if not (MODEL_DIR / "config.json").exists():
        raise SystemExit(f"No Whisper model in '{MODEL_DIR}'. Set AMAAN_STT_MODEL_DIR in .env (see .env.example).")
    threading.Thread(target=load_model, daemon=True).start()
    for extra in args.extra:
        if extra.strip() and Path(extra).name not in MODELS:
            print(f"Skipping '{extra}': no Whisper model there (config.json missing).", flush=True)
    print(f"Amaan speech-to-text on http://{args.host}:{args.port} (models: {', '.join(MODELS)}; "
          f"default {DEFAULT}; loading...)", flush=True)
    uvicorn.run(app, host=args.host, port=args.port, log_level="warning")
