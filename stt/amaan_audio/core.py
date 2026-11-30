"""Load audio, cut it into 4-second windows, score each window with the ONNX model, decide."""
from __future__ import annotations

import json
import math
import shutil
import subprocess
import time
import wave
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
CFG = json.loads((HERE / "config.json").read_text())
SR = CFG["sample_rate"]
CROP = CFG["window_samples"]           # 64,600 samples = 4.04 s
STRIDE = CFG["file_stride_samples"]    # 2.02 s between windows for files


def _resample(x: np.ndarray, sr: int) -> np.ndarray:
    if sr == SR:
        return x.astype(np.float32)
    from scipy.signal import resample_poly
    g = math.gcd(int(sr), SR)
    return resample_poly(x, SR // g, int(sr) // g).astype(np.float32)


def load_audio(path: str | Path) -> np.ndarray:
    """Any audio file -> mono float32 at 16 kHz. WhatsApp .opus/.ogg, .m4a, .mp3, .aac, .amr need ffmpeg."""
    path = str(path)
    if shutil.which("ffmpeg"):
        cmd = ["ffmpeg", "-nostdin", "-loglevel", "error", "-i", path, "-f", "f32le", "-ac", "1", "-ar", str(SR), "-"]
        raw = subprocess.run(cmd, check=True, capture_output=True).stdout
        return np.frombuffer(raw, dtype=np.float32).copy()
    if path.lower().endswith(".wav"):                       # fallback without ffmpeg: plain PCM wav only
        with wave.open(path) as f:
            sr, ch, sw, n = f.getframerate(), f.getnchannels(), f.getsampwidth(), f.getnframes()
            data = np.frombuffer(f.readframes(n), dtype={1: np.uint8, 2: np.int16, 4: np.int32}[sw])
        x = data.astype(np.float32)
        x = (x - 128) / 128 if sw == 1 else x / float(np.iinfo(data.dtype).max + 1)
        if ch > 1:
            x = x.reshape(-1, ch).mean(axis=1)
        return _resample(x, sr)
    raise RuntimeError("ffmpeg is not on PATH (needed for m4a/mp3/opus). Install it, e.g. conda install -c conda-forge ffmpeg")


def windows(x: np.ndarray) -> tuple[np.ndarray, list[float]]:
    """Overlapping 4.04 s windows every 2.02 s (last one aligned to the end); short clips are repeat-padded."""
    if len(x) <= CROP:
        reps = int(math.ceil(CROP / max(len(x), 1)))
        return np.tile(x, reps)[:CROP][None, :].astype(np.float32), [0.0]
    starts = list(range(0, len(x) - CROP + 1, STRIDE))
    if starts[-1] != len(x) - CROP:
        starts.append(len(x) - CROP)
    return np.stack([x[s:s + CROP] for s in starts]).astype(np.float32), [s / SR for s in starts]


class AudioDeepfakeDetector:
    """Higher score = more real. Verdict rules (same as the Amaan demo):
       LIKELY FAKE  if any window < threshold - margin
       LIKELY REAL  if the average > threshold + margin and every window > threshold
       UNCERTAIN    otherwise"""

    def __init__(self, model_path: str | Path | None = None, threshold: float | None = None,
                 margin: float | None = None, threads: int | None = None):
        import onnxruntime as ort
        self.model_path = Path(model_path) if model_path else HERE / CFG["model_file"]
        if not self.model_path.exists():
            raise FileNotFoundError(f"model not found: {self.model_path} (copy student_int8.onnx there)")
        self.thr = CFG["threshold"] if threshold is None else float(threshold)
        self.margin = CFG["margin"] if margin is None else float(margin)
        so = ort.SessionOptions()
        so.intra_op_num_threads = threads or CFG["threads"]
        self.sess = ort.InferenceSession(str(self.model_path), so, providers=["CPUExecutionProvider"])
        self.input_name = self.sess.get_inputs()[0].name
        self.name = CFG["model_name"]
        self.size_mb = self.model_path.stat().st_size / 1e6

    # ----------------------------------------------------------------- scoring
    def score_window(self, w: np.ndarray) -> float:
        """One window of exactly 64,600 samples (16 kHz mono float32) -> score."""
        w = np.asarray(w, dtype=np.float32).reshape(1, -1)
        return float(np.asarray(self.sess.run(None, {self.input_name: w})[0]).reshape(-1)[0])

    def verdict(self, scores, margin: float | None = None) -> str:
        m = self.margin if margin is None else margin
        s = np.asarray(scores, dtype=np.float64)
        if s.min() < self.thr - m:
            return "LIKELY FAKE"
        if s.mean() > self.thr + m and s.min() > self.thr:
            return "LIKELY REAL"
        return "UNCERTAIN"

    def check_array(self, x: np.ndarray, sr: int = SR, margin: float | None = None) -> dict:
        x = _resample(np.asarray(x, dtype=np.float32), sr)
        dur = len(x) / SR
        if dur < 1.0:
            return {"verdict": "TOO SHORT", "duration": dur}
        w, starts = windows(x)
        t0 = time.perf_counter()
        s = np.array([self.score_window(wi) for wi in w])
        secs = time.perf_counter() - t0
        return {"verdict": self.verdict(s, margin), "duration": dur, "scores": s.tolist(), "starts": starts,
                "threshold": self.thr, "margin": self.margin if margin is None else margin,
                "mean": float(s.mean()), "lowest": float(s.min()), "n_windows": len(s),
                "seconds": secs, "model": self.name}

    def check_file(self, path: str | Path, margin: float | None = None) -> dict:
        res = self.check_array(load_audio(path), SR, margin)
        res["file"] = str(path)
        return res

    # --------------------------------------------------------------- real time
    def live(self, margin: float | None = None, vote_k: int = 1):
        from .live import LiveDetector
        return LiveDetector(self.score_window, self.thr, self.margin if margin is None else margin, vote_k=vote_k)
