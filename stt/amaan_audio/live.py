"""Real-time deepfake check on a live audio stream (no UI code here).

The same logic is meant to be ported to the phone app:
  1. keep the last ~4 s of audio in a buffer (at whatever rate the mic gives),
  2. every HOP seconds take the newest 4.04 s, resample it to 16 kHz in one piece,
  3. skip the window if it is mostly silence (simple energy check),
  4. score it with the model (higher = more real),
  5. decide from the last few speech windows, never from one window alone:
       LIKELY FAKE  if >= VOTE_K of the last VOTE_N speech windows are below thr - margin
                    (VOTE_K = 1 is the same rule as the whole-file check; 2 is stricter)
       LIKELY REAL  if the last (up to VOTE_N, at least 2) speech windows are all above thr + margin
       UNCERTAIN    otherwise
     Once a fake is seen the session stays "flagged" (it is reported even if later windows look real).

Resampling the whole window at once (instead of each small chunk) avoids clicks at chunk
boundaries, which the detector could mistake for synthesis artefacts.
"""
from __future__ import annotations

import time
from dataclasses import dataclass, field
from math import gcd
from typing import Callable

import numpy as np
from scipy.signal import resample_poly

from .core import CROP, SR

HOP_S = 1.0          # score a new window every second of audio
VOTE_N = 3           # look at the last 3 speech windows ...
VOTE_K = 1           # ... and alert if this many sound fake (1 = same rule as the whole-file check;
                     #     2 = stricter, fewer false alarms in noisy rooms)
SPEECH_DB = -45.0    # 20 ms frames louder than this (dBFS) count as speech
MIN_SPEECH = 0.25    # a window needs >= 25% speech frames to be scored


def to_float_mono(x: np.ndarray) -> np.ndarray:
    """Browser / mic chunks arrive as int16 (or float), mono or stereo."""
    x = np.asarray(x)
    if x.ndim > 1:
        x = x.mean(axis=1) if x.shape[1] <= 8 else x.mean(axis=0)
    if np.issubdtype(x.dtype, np.integer):
        x = x.astype(np.float32) / float(np.iinfo(x.dtype).max + 1)
    return x.astype(np.float32, copy=False)


def speech_fraction(w: np.ndarray, sr: int = SR, frame_s: float = 0.02, db: float = SPEECH_DB) -> float:
    n = int(sr * frame_s)
    k = len(w) // n
    if k == 0:
        return 0.0
    fr = w[:k * n].reshape(k, n)
    e = 10 * np.log10(np.mean(fr ** 2, axis=1) + 1e-10)
    return float(np.mean(e > db))


@dataclass
class WindowResult:
    t_end: float            # seconds since start of the stream
    score: float | None     # None = skipped (silence)
    speech: float
    ms: float               # model time for this window
    fake_vote: bool = False


@dataclass
class LiveDetector:
    score_fn: Callable[[np.ndarray], float]   # takes (CROP,) float32 at 16 kHz, returns score
    thr: float
    margin: float = 1.0
    hop_s: float = HOP_S
    vote_n: int = VOTE_N
    vote_k: int = VOTE_K
    results: list[WindowResult] = field(default_factory=list)
    first_fake_at: float | None = None
    _buf: np.ndarray = field(default_factory=lambda: np.zeros(0, np.float32))
    _sr: int | None = None
    _total: int = 0          # samples seen at the native rate
    _next_at: float = 0.0    # stream time (s) at which the next window is due
    _last_ms: float = 0.0

    # ------------------------------------------------------------------ input
    def push(self, chunk: np.ndarray, sr: int) -> list[WindowResult]:
        """Add a chunk of audio; returns the windows scored because of it (usually 0 or 1).

        The chunk is split at the moments a window is due, so windows always end at the same
        times (4.04 s, then every hop) whatever the chunk size is."""
        x = to_float_mono(chunk)
        if self._sr is None:
            self._sr = int(sr)
            self._next_at = CROP / SR            # first window once 4.04 s are in
        elif int(sr) != self._sr:                # rate changed: start over
            self.reset()
            return self.push(chunk, sr)
        new = []
        while len(x):
            due = int(round(self._next_at * self._sr)) - self._total
            take = len(x) if due <= 0 else min(len(x), due)
            self._append(x[:take])
            x = x[take:]
            if self.elapsed + 1e-9 >= self._next_at:
                new.append(self._score_latest())
                # if the model is slower than the hop (e.g. the big teacher on a laptop), back off
                hop = max(self.hop_s, 1.2 * self._last_ms / 1000)
                self._next_at = self.elapsed + hop
        return new

    def flush(self, min_new_s: float = 0.5) -> list[WindowResult]:
        """Stream ended: score the last 4 s if at least min_new_s of it has not been checked yet."""
        if not self._sr or self._total < SR:      # under 1 s of audio: nothing useful
            return []
        last = self.results[-1].t_end if self.results else 0.0
        if self.elapsed - last >= min_new_s:
            return [self._score_latest()]
        return []

    def _append(self, x: np.ndarray):
        need = int(np.ceil(CROP * self._sr / SR)) + self._sr // 10
        self._buf = np.concatenate([self._buf, x])[-need:]
        self._total += len(x)

    def reset(self):
        self.results.clear()
        self.first_fake_at = None
        self._buf = np.zeros(0, np.float32)
        self._sr = None
        self._total = 0
        self._next_at = 0.0

    @property
    def elapsed(self) -> float:
        return self._total / self._sr if self._sr else 0.0

    # ---------------------------------------------------------------- scoring
    def _latest_window(self) -> np.ndarray:
        x = self._buf
        if self._sr != SR:
            g = gcd(SR, self._sr)
            x = resample_poly(x, SR // g, self._sr // g).astype(np.float32)
        if len(x) < CROP:
            x = np.pad(x, (CROP - len(x), 0))
        return x[-CROP:]

    def _score_latest(self) -> WindowResult:
        w = self._latest_window()
        sp = speech_fraction(w)
        if sp < MIN_SPEECH:
            r = WindowResult(self.elapsed, None, sp, 0.0)
        else:
            t0 = time.perf_counter()
            s = float(self.score_fn(w))
            self._last_ms = (time.perf_counter() - t0) * 1000
            r = WindowResult(self.elapsed, s, sp, self._last_ms, s < self.thr - self.margin)
        self.results.append(r)
        if self.state()[0] == "LIKELY FAKE" and self.first_fake_at is None:
            self.first_fake_at = r.t_end
        return r

    # --------------------------------------------------------------- decision
    def speech_windows(self) -> list[WindowResult]:
        return [r for r in self.results if r.score is not None]

    def state(self) -> tuple[str, str]:
        """(verdict, short explanation)"""
        if self.elapsed < CROP / SR and not self.results:
            return "LISTENING", f"{self.elapsed:.1f} of {CROP / SR:.0f} s needed for the first check"
        sw = self.speech_windows()
        last = sw[-self.vote_n:]
        if not last:
            return "NO SPEECH", "waiting for someone to talk"
        n_fake = sum(r.fake_vote for r in last)
        if n_fake >= self.vote_k:
            return "LIKELY FAKE", f"{n_fake} of the last {len(last)} speech windows sound synthetic"
        if len(last) >= 2 and all(r.score > self.thr + self.margin for r in last):
            return "LIKELY REAL", f"the last {len(last)} speech windows all sound real"
        if len(last) < 2:
            return "UNCERTAIN", "need one more second of speech"
        return "UNCERTAIN", f"{n_fake} of the last {len(last)} speech windows sound synthetic"
