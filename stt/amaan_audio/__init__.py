"""Amaan audio deepfake detection module (Ali Hammoud).

    from amaan_audio import AudioDeepfakeDetector
    det = AudioDeepfakeDetector()                 # loads the 8-bit phone model once
    res = det.check_file("voice_note.m4a")        # dict with verdict, scores, timings
    print(res["verdict"])                         # LIKELY REAL / LIKELY FAKE / UNCERTAIN / TOO SHORT

Real time:
    live = det.live()                             # LiveDetector
    live.push(chunk, sample_rate)                 # feed mic / call audio as it arrives
    verdict, why = live.state()
    live.flush()                                  # when the stream ends

Everything runs locally (onnxruntime on CPU); no audio leaves the machine.
"""
from .core import AudioDeepfakeDetector, load_audio
from .live import LiveDetector

__all__ = ["AudioDeepfakeDetector", "LiveDetector", "load_audio"]
