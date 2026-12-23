"""Training-only grouped selection, then an independent comparison on new cues."""

from collections import deque

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.naive_bayes import GaussianNB
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import RobustScaler

from backend.dsp import CHANNELS, FS, quality

KINDS = ("regularized", "gaussian", "alpha")
N_TRAIN, N_TEST, WINDOWS = 16, 8, 6
STEP = FS // 2


def possible_eye_motion(filtered):
    """Heuristic for fast spatial changes, in microvolts at 256 Hz."""
    if len(filtered) < 40:
        return False
    left, right = filtered[:, 1:3].T
    forehead = (left + right) / 2
    ears = (filtered[:, 0] + filtered[:, 3]) / 2
    # Compare the forehead sensors and the front-to-ear gradient. Require both
    # excursion and speed on the same trace to spare slow baseline drift.
    kernel = np.ones(16) / 16
    for trace, span, change in (
        (left - right, 62, 40),
        (forehead - ears, 76, 48),
        (forehead, 60, 40),
    ):
        smooth = np.convolve(trace, kernel, "valid")
        if np.ptp(smooth) > span and np.max(np.abs(smooth[24:] - smooth[:-24])) > change:
            return True
    return False


def screen(raw, filtered):
    """A two-second window. Reasons describe measured excursions, not their causes."""
    for ch, status in zip(CHANNELS, quality(raw)):
        if status != "stable":
            return f"{ch} {status}"
    if not np.isfinite(filtered).all() or not np.isfinite(raw).all():
        return "Invalid sample"
    # Short steps and spikes can slip through the original amplitude test.
    thresholds = (
        (np.max(np.abs(np.diff(raw, axis=0)), axis=0), 75, "sharp step"),
        (np.ptp(filtered, axis=0), 175, "large swing"),
        (np.std(np.diff(filtered, axis=0), axis=0), 14, "fast activity"),
    )
    for values, limit, reason in thresholds:
        if max(values) > limit:
            return f"{CHANNELS[values.argmax()]} {reason}"
    # A large packet-synchronous line in this headset previously dominated AF8.
    t = np.arange(len(filtered))
    line = np.sqrt(2) * np.abs(np.exp(-2j * np.pi * t / 12) @ filtered) / len(t)
    if max(line) > 14:
        return f"{CHANNELS[line.argmax()]} 21.33 Hz"
    if possible_eye_motion(filtered):
        return "Possible eye movement"
    return ""


def transform(x, kind):
    # Inputs are log band powers in band-major order. Normalize within channel.
    x = np.asarray(x).reshape(-1, 5, 4)
    relative = x - np.logaddexp.reduce(x, axis=1, keepdims=True)
    ears = x[:, 2, [0, 3]]
    rel = relative[:, 2, [0, 3]]
    if kind == "alpha":
        return np.column_stack([ears.mean(1), rel.mean(1)])
    if kind == "gaussian":
        return np.column_stack([rel, relative[:, 3, [1, 2]], ears.mean(1)])
    return np.column_stack([relative[:, 1:4].reshape(len(x), -1), ears])


def learn(x, y, kind):
    clf = (
        GaussianNB(var_smoothing=0.2)
        if kind == "gaussian"
        else LogisticRegression(alpha=4.0, max_iter=500)
    )
    return make_pipeline(RobustScaler(), clf).fit(transform(x, kind), y)


def models(blocks, labels, select=False):
    if len(blocks) != N_TRAIN or len(labels) != N_TRAIN:
        raise ValueError("Finish guided training first.")
    x = np.array(blocks, dtype=float)
    if x.shape != (N_TRAIN, WINDOWS, 20) or not np.isfinite(x).all():
        raise ValueError("Incomplete training data.")
    x = x.reshape(-1, 20)
    y = np.repeat(labels, WINDOWS)
    group = np.repeat(np.arange(N_TRAIN) // 4, WINDOWS)
    fitted, cv = {}, {}
    for kind in KINDS:
        if select:
            pred = np.zeros_like(y)
            for i in range(4):
                test = group == i
                assert np.sum(y[test]) == len(y[test]) // 2
                m = learn(x[~test], y[~test], kind)
                pred[test] = m.predict(transform(x[test], kind))
            cv[kind] = round(float(np.mean(pred == y)), 4)
        fitted[kind] = learn(x, y, kind)
    return fitted, cv


def scores(model, kind, values):
    return model.predict_proba(transform(values, kind))[:, 1]


class Decision:
    """Abstain on an unstable recent history or after a rejected segment."""

    def __init__(self):
        self.history = deque(maxlen=5)

    def feedback(self):
        """Only preview an opening trend. Reserve closure for sustained evidence."""
        h = list(self.history)
        if not h:
            return {"stage": "waiting", "latest": None, "mean": None, "trend": None, "count": 0}
        mean = sum(h) / len(h)
        pair = h[-2:]
        trend = None
        if len(pair) == 2:
            if min(pair) >= 0.55 and sum(pair) / 2 >= 0.65:
                trend = "Closed"
            elif max(pair) <= 0.45 and sum(pair) / 2 <= 0.35:
                trend = "Open"
        if len(h) < 3:
            stage = "warming"
        elif (mean >= 0.65 and min(h[-3:]) >= 0.55) or (mean <= 0.35 and max(pair) <= 0.45):
            stage = "decided"
        elif min(pair) < 0.5 < max(pair) or (trend and ((mean > 0.5) != (trend == "Closed"))):
            stage = "changing"
        else:
            stage = "weak"
        if trend == "Closed" and stage != "decided":
            trend = None
        return dict(
            stage=stage, latest=round(h[-1], 4), mean=round(mean, 4), trend=trend, count=len(h)
        )

    def add(self, p):
        if p is None or not np.isfinite(p):
            self.history.clear()
            return None
        self.history.append(float(p))
        status = self.feedback()
        return status["mean"] if status["stage"] == "decided" else None


def evaluate(features_by_step, label, estimators):
    """One shared mask. Score once per 2 s, after rolling updates every 0.5 s."""
    sampled = list(range(0, len(features_by_step), 4))
    valid = [j for j in sampled if features_by_step[j] is not None]
    indices = [j for j, x in enumerate(features_by_step) if x is not None]
    result = {}
    breakdown = {}
    for kind, model in estimators.items():
        ps = (
            dict(zip(indices, scores(model, kind, [features_by_step[i] for i in indices])))
            if indices
            else {}
        )
        d = Decision()
        smooth = []
        counts = {}
        for j in range(len(features_by_step)):
            smooth.append(d.add(ps.get(j)))
            if j in valid and smooth[-1] is None:
                reason = d.feedback()["stage"]
                counts[reason] = counts.get(reason, 0) + 1
        breakdown[kind] = counts
        result[kind] = [
            [int(ps[j] >= 0.5), None if smooth[j] is None else int(smooth[j] >= 0.5)] for j in valid
        ]
    return dict(label=label, predictions=result, valid=len(valid), breakdown=breakdown)


def comparison(tests, cv):
    result = {}
    for kind in KINDS:
        reasons = {}
        matrix = np.zeros((2, 2), int)
        decided = np.zeros((2, 2), int)
        for block in tests:
            for reason, num in block.get("breakdown", {}).get(kind, {}).items():
                reasons[reason] = reasons.get(reason, 0) + num
            for raw, smoothed in block["predictions"][kind]:
                matrix[block["label"], raw] += 1
                if smoothed is not None:
                    decided[block["label"], smoothed] += 1
        n = int(matrix.sum())
        issued = int(decided.sum())
        counts = matrix.sum(1)
        score = float(np.mean(np.diag(matrix) / counts)) if min(counts) > 0 else None
        result[kind] = dict(
            kind=kind,
            score=score,
            matrix=matrix.tolist(),
            n=n,
            cv=cv[kind],
            decisions=decided.tolist(),
            issued=issued,
            correct=int(decided.trace()),
            uncertain=n - issued,
            breakdown=reasons,
            skipped=len(tests) * WINDOWS - n,
            eligible=bool(min(counts) >= 12 and min(decided.sum(1)) >= 6),
        )
    return result
