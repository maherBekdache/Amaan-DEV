"""Adapt the supplied CPU detector to Amaan's decoded audio and voice API."""

from threading import Lock

import numpy as np

from amaan_audio import AudioDeepfakeDetector
from amaan_audio.core import CROP, SR


_cpu = Lock()
_detector: AudioDeepfakeDetector | None = None


def detect_clone(audio: np.ndarray, live: bool) -> dict:
    global _detector
    duration = len(audio) / SR
    with _cpu:
        if _detector is None:
            _detector = AudioDeepfakeDetector()
        detector = _detector
        result = {"threshold": detector.thr, "margin": detector.margin, "duration": duration}
        if live:
            # The mic sends overlapping windows from one continuous recording. Reuse
            # the supplied live detector's padding, silence gate and scoring.
            stream = detector.live()
            windows = stream.push(audio[-CROP:], SR)
            if not windows:
                windows = stream.flush()
            return {
                **result,
                "verdict": stream.state()[0] if windows else "TOO SHORT",
                "windows": [
                    {"start": max(0, duration - CROP / SR), "end": duration, "score": window.score}
                    for window in windows
                ],
            }
        checked = detector.check_array(audio)
        return {
            **result,
            "verdict": checked["verdict"],
            "windows": [
                {"start": start, "end": min(start + CROP / SR, duration), "score": score}
                for start, score in zip(checked.get("starts", []), checked.get("scores", []), strict=True)
            ],
        }
