"""Personalized open/closed classifier with three distinct open-eye contexts."""

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import RobustScaler

from backend.dsp import features
from ml.guided import Decision, learn, scores, transform

CONDITIONS = ("focus", "read", "glance", "shut")
MOTION = "Possible eye movement"
KINDS = ("regularized", "movement")


def vector(filtered):
    # Preserve the first 20 features for an exact replay of Relative power.
    left, right = filtered[:, 1:3].T
    front = (left + right) / 2
    ears = (filtered[:, 0] + filtered[:, 3]) / 2
    extra = []
    for trace in (left - right, front, front - ears):
        sm = np.convolve(trace, np.ones(16) / 16, "valid")
        extra.extend([np.ptp(sm), np.max(np.abs(sm[24:] - sm[:-24]))])
    return np.r_[features(filtered), np.log1p(extra)]


def design(rows):
    x = np.asarray(rows, dtype=float)
    return np.column_stack(
        [transform(x[:, :20], "regularized"), transform(x[:, :20], "alpha")[:, 1], x[:, 20:]]
    )


def fit(blocks):
    if len(blocks) != 16 or any(sum(b["cue"] == k for b in blocks) != 4 for k in CONDITIONS):
        raise ValueError("Finish all four sets first.")
    x, y, w = [], [], []
    # Give equal total weight to each round within each class. Three open
    # contexts together have the same weight as the four closed rounds.
    for b in blocks:
        closed = int(b["cue"] == "shut")
        n = len(b["rows"])
        if n < 3:
            raise ValueError("Insufficient training data.")
        x.extend(b["rows"])
        y.extend([closed] * n)
        w.extend([(3 if closed else 1) / n] * n)
    model = make_pipeline(RobustScaler(), LogisticRegression(alpha=4.0, max_iter=500))
    return model.fit(design(x), y, logisticregression__sample_weight=np.array(w) * len(w) / sum(w))


def estimators(data):
    p = data["baseline"]
    x = np.vstack(p["blocks"])
    y = np.repeat(p["labels"], len(p["blocks"][0]))
    return dict(
        regularized=learn(x, y, "regularized"),
        movement=fit(data["blocks"]),
        alpha=learn(x, y, "alpha"),
    )


def usable(p, moving, kind):
    # A movement can support opening but cannot contribute evidence of closure.
    return None if moving and (kind != "movement" or p >= 0.5) else p


def evaluate(cue, steps, models):
    """Replay half-second updates. Sample a decision every 2 s after warm-up."""
    valid = [i for i, x in enumerate(steps) if x is not None]
    rows = np.asarray([steps[i][0] for i in valid])
    out = {}
    # Freeze both components on the earlier guided profile. Blend probability
    # estimates before applying the same artifact veto and smoothing as Relative power.
    estimates = {kind: [] for kind in KINDS}
    if "alpha" in models:
        estimates["hybrid"] = []
    if valid:
        baseline = scores(models["regularized"], "regularized", rows[:, :20])
        estimates["regularized"] = baseline
        estimates["movement"] = models["movement"].predict_proba(design(rows))[:, 1]
        if "alpha" in models:
            ear = scores(models["alpha"], "alpha", rows[:, :20])
            estimates["hybrid"] = (baseline + ear) / 2
    for kind, vals in estimates.items():
        ps = dict(zip(valid, vals, strict=True))
        decision = Decision()
        results = []
        for i, x in enumerate(steps):
            p = ps.get(i)
            q = decision.add(None if x is None else usable(p, x[1], kind))
            if i % 4 == 2:
                results.append(
                    [None if p is None else int(p >= 0.5), None if q is None else int(q >= 0.5)]
                )
        out[kind] = results
    return dict(cue=cue, calls=out)


def compare(tests):
    reports = {}
    kinds = list(KINDS)
    # Partial or archived sessions from before the hybrid must stay comparable.
    if tests and all("hybrid" in t["calls"] for t in tests):
        kinds.append("hybrid")
    for kind in kinds:
        raw = np.zeros((2, 2), int)
        counts = {k: [0, 0, 0] for k in CONDITIONS}
        for trial in tests:
            cue = trial["cue"]
            for score, call in trial["calls"][kind]:
                if score is not None:
                    raw[int(cue == "shut"), score] += 1
                counts[cue][2 if call is None else call] += 1
        n = raw.sum(axis=1)
        total = sum(map(sum, counts.values()))
        closed = counts["shut"]
        opened = np.sum([counts[k] for k in CONDITIONS[:-1]], axis=0).tolist()
        issued = sum(opened[:2]) + sum(closed[:2])
        reports[kind] = dict(
            kind=kind,
            score=float(np.mean(raw.diagonal() / n)) if min(n) else None,
            matrix=raw.tolist(),
            byCue=counts,
            issued=issued,
            total=total,
            correct=opened[0] + closed[1],
            skipped=total - int(n.sum()),
            falseClosed=opened[1],
            missed=closed[0],
            eligible=bool(
                kind in KINDS
                and min(n) >= 6
                and all(sum(v[:2]) >= 3 for v in counts.values())
                and closed[1] >= 3
                and opened[0] >= 9
            ),
        )
    return reports
