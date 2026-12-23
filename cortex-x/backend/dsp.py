"""Acquisition-independent signal transforms. Array convention: samples × channels."""

import numpy as np
from scipy import signal

FS = 256
CHANNELS = ("TP9", "AF7", "AF8", "TP10")
BANDS = ((1, 4), (4, 8), (8, 13), (13, 30), (30, 46))
SOS = signal.butter(4, [1, 45], btype="bandpass", fs=FS, output="sos")


class Simulator:
    def __init__(self, seed=None):
        self.rng = np.random.default_rng(seed)
        self.offset = 0
        self.phase = self.rng.uniform(-np.pi, np.pi, size=(7, 4))

    def next(self, n, state="cycle"):
        t = (np.arange(n)[:, None] + self.offset) / FS
        self.offset += n
        closed = (0.5 + 0.5 * np.sin(0.42 * t)) if state == "cycle" else int(state == "closed")
        alpha = (4 + 13 * closed) * np.array([1.2, 0.9, 0.85, 1.16])
        beta = 3 + 6 * (1 - closed)
        y = self.rng.normal(0, 4.2, (n, 4))
        for p, hz, mag in zip(
            self.phase,
            [2, 5.8, 9.8, 11.3, 17.6, 23, 34],
            [3, 4, alpha, alpha * 0.32, beta, beta * 0.45, 1.5],
        ):
            y += (
                mag
                * np.sin(2 * np.pi * t * hz + p + 0.7 * np.sin(t * 3 + p))
                * (1 + 0.24 * np.cos(t * 1.3 + p))
            )
        return y


class Filter:
    def __init__(self):
        self.zi = None

    def apply(self, x):
        if self.zi is None:
            self.zi = signal.sosfilt_zi(SOS)[:, :, None] * x[0]
        y, self.zi = signal.sosfilt(SOS, x, axis=0, zi=self.zi)
        return y


def power(x):
    f, psd = signal.welch(x, fs=FS, nperseg=FS, axis=0)
    bands = np.stack([psd[(f >= lo) & (f < hi)].sum(0) for lo, hi in BANDS])
    return bands, psd[1:46].mean(1)


def features(x):
    bands, _ = power(x)
    return np.log(bands + 1e-6).ravel()


def quality(raw):
    # Heuristic only. No impedance measurement is available via these packets.
    sd = raw.std(axis=0)
    return [
        "flat" if s < 0.5 else "noisy" if s > 85 or p > 300 or a > 990 else "stable"
        for s, p, a in zip(sd, np.ptp(raw, axis=0), np.abs(raw).max(0))
    ]


def metrics(filtered, raw):
    bands, spec = power(filtered)
    rel = bands.mean(1)
    rel = 100 * rel / max(rel.sum(), 1e-9)
    return dict(
        bands=rel.round(2).tolist(),
        spectrum=(10 * np.log10(spec + 1e-10)).round(2).tolist(),
        rms=np.sqrt((filtered**2).mean(0)).round(2).tolist(),
        quality=quality(raw),
        peak=int(spec.argmax() + 1),
        perChannel=(100 * bands / np.maximum(bands.sum(0), 1e-9)).T.round(2).tolist(),
    )
