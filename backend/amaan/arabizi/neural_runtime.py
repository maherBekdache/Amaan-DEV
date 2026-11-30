# Synced from lebanese-transliterator by scripts/export_to_amaan.py. Edit it there, not here.
"""Pure-NumPy runtime for the trained model (no PyTorch needed), for lightweight CPU deployment
(e.g. inside the Amaan backend). Same greedy decoding with a key/value cache.

  python -m model.numpy_runtime --export checkpoints        # writes checkpoints/model_fp16.npz (+ meta)
  rt = NumpyModel("checkpoints/model_fp16.npz"); rt.greedy([[ids...]])
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np

PAD, BOS, EOS = 0, 1, 2


def export(ckpt_dir: Path, name: str = "best.pt", dtype=np.float16) -> Path:
    import torch
    ck = torch.load(ckpt_dir / name, map_location="cpu", weights_only=False)
    arrays = {k: v.float().numpy().astype(dtype) for k, v in ck["state"].items()}
    out = ckpt_dir / "model_fp16.npz"
    np.savez_compressed(out, **arrays)
    (ckpt_dir / "model_config.json").write_text(json.dumps(ck["config"]), encoding="utf-8")
    return out


def _ln(x, w, b, eps=1e-5):
    m = x.mean(-1, keepdims=True)
    v = ((x - m) ** 2).mean(-1, keepdims=True)
    return (x - m) / np.sqrt(v + eps) * w + b


def _gelu(x):
    from math import sqrt
    return 0.5 * x * (1 + _erf(x / sqrt(2)))


def _erf(x):
    # Abramowitz-Stegun 7.1.26 (max error 1.5e-7)
    s = np.sign(x)
    x = np.abs(x)
    t = 1 / (1 + 0.3275911 * x)
    y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * np.exp(-x * x)
    return s * y


def _softmax(x):
    x = x - x.max(-1, keepdims=True)
    e = np.exp(x)
    return e / e.sum(-1, keepdims=True)


class NumpyModel:
    def __init__(self, npz: str | Path):
        npz = Path(npz)
        self.w = {k: v.astype(np.float32) for k, v in np.load(npz).items()}
        # weight matrices stored transposed and contiguous: x @ W is much faster than x @ W.T on a view
        self.wt = {k[:-len(".weight")]: np.ascontiguousarray(v.T) for k, v in self.w.items()
                   if k.endswith(".weight") and v.ndim == 2 and not k.startswith(("emb.", "pos."))}
        self.emb_t = np.ascontiguousarray(self.w["emb.weight"].T)
        cfg = json.loads((npz.parent / "model_config.json").read_text(encoding="utf-8"))
        self.cfg = cfg
        self.d, self.h = cfg["d_model"], cfg["n_heads"]
        self.dk = self.d // self.h
        self.scale = np.sqrt(self.d)

    def lin(self, x, name):
        w = self.wt[name]
        y = x.reshape(-1, x.shape[-1]) @ w             # 2-D matmul always takes the fast BLAS path
        y += self.w[name + ".bias"]
        return y.reshape(*x.shape[:-1], w.shape[1])

    def split(self, x):
        b, t, _ = x.shape
        return x.reshape(b, t, self.h, self.dk).transpose(0, 2, 1, 3)

    def attn(self, q, k, v, mask=None):
        s = q @ k.transpose(0, 1, 3, 2) / np.sqrt(self.dk)
        if mask is not None:
            s = np.where(mask, s, -1e9)
        y = _softmax(s) @ v
        b, h, t, d = y.shape
        return y.transpose(0, 2, 1, 3).reshape(b, t, h * d)

    def embed(self, ids, offset=0):
        pos = np.minimum(np.arange(offset, offset + ids.shape[1]), self.cfg["max_len"] - 1)
        return self.w["emb.weight"][ids] * self.scale + self.w["pos.weight"][pos][None]

    def encode(self, src):
        mask = (src != PAD)[:, None, None, :]
        x = self.embed(src)
        for i in range(self.cfg["enc_layers"]):
            p = f"enc.{i}."
            h = _ln(x, self.w[p + "n1.weight"], self.w[p + "n1.bias"])
            q, k, v = (self.split(self.lin(h, p + f"att.{n}")) for n in "qkv")
            x = x + self.lin(self.attn(q, k, v, mask), p + "att.o")
            h = _ln(x, self.w[p + "n2.weight"], self.w[p + "n2.bias"])
            x = x + self.lin(_gelu(self.lin(h, p + "ff.l1")), p + "ff.l2")
        return _ln(x, self.w["enc_norm.weight"], self.w["enc_norm.bias"]), mask

    def greedy(self, src: np.ndarray, max_len: int | None = None):
        mem, mask = self.encode(src)
        b = src.shape[0]
        max_len = max_len or min(self.cfg["max_len"] - 1, int(src.shape[1] * 1.6) + 8)
        cross = []
        for i in range(self.cfg["dec_layers"]):
            p = f"dec.{i}.cross."
            cross.append((self.split(self.lin(mem, p + "k")), self.split(self.lin(mem, p + "v"))))
        cache = [None] * self.cfg["dec_layers"]
        tok = np.full((b, 1), BOS, dtype=np.int64)
        out, done = [], np.zeros(b, bool)
        logp = np.zeros(b)
        n = np.zeros(b)
        for t in range(max_len):
            y = self.embed(tok, t)
            for i in range(self.cfg["dec_layers"]):
                p = f"dec.{i}."
                h = _ln(y, self.w[p + "n1.weight"], self.w[p + "n1.bias"])
                q, k, v = (self.split(self.lin(h, p + f"self_att.{x}")) for x in "qkv")
                if cache[i] is not None:
                    k = np.concatenate([cache[i][0], k], 2)
                    v = np.concatenate([cache[i][1], v], 2)
                cache[i] = (k, v)
                y = y + self.lin(self.attn(q, k, v), p + "self_att.o")
                h = _ln(y, self.w[p + "n2.weight"], self.w[p + "n2.bias"])
                q = self.split(self.lin(h, p + "cross.q"))
                y = y + self.lin(self.attn(q, *cross[i], mask), p + "cross.o")
                h = _ln(y, self.w[p + "n3.weight"], self.w[p + "n3.bias"])
                y = y + self.lin(_gelu(self.lin(h, p + "ff.l1")), p + "ff.l2")
            logits = _ln(y[:, -1], self.w["dec_norm.weight"], self.w["dec_norm.bias"]) @ self.emb_t
            lp = logits - logits.max(-1, keepdims=True)
            lp = lp - np.log(np.exp(lp).sum(-1, keepdims=True))
            nxt = lp.argmax(-1)
            nxt = np.where(done, PAD, nxt)
            logp += np.where(done, 0, lp[np.arange(b), nxt])
            n += ~done
            out.append(nxt)
            done |= nxt == EOS
            if done.all():
                break
            tok = nxt[:, None]
        return np.stack(out, 1), np.exp(logp / np.maximum(n, 1))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--export", required=True, help="checkpoint folder")
    a = ap.parse_args()
    print(export(Path(a.export)))
