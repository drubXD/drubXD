"""Offline, read-only replay of the Muse movement session using the prior guided models."""

import argparse
import json
import os
import sqlite3
from contextlib import closing
from pathlib import Path

import numpy as np

from ml.guided import N_TRAIN, WINDOWS, learn, scores, transform
from ml.movement import CONDITIONS


def read_session(path):
    # Archive initialization marks unfinished recordings as interrupted. Avoid it here.
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        row = db.execute(
            "SELECT data FROM profiles WHERE source=?", ("Movement/Muse 2",)
        ).fetchone()
    if not row:
        raise ValueError("No saved Muse movement session.")
    return json.loads(row[0])


def motion_mask(rows):
    # vector() stores log1p(span, change) for left-right, front and front-ears.
    slopes = np.expm1(rows[:, 20:]).reshape(-1, 3, 2)
    limits = np.array([[62, 40], [60, 40], [76, 48]])
    return (slopes > limits).all(axis=2).any(axis=1)


def counts(y, cues, ps):
    positive = ps >= 0.5
    return dict(
        balanced=float((positive[y == 1].mean() + (~positive[y == 0]).mean()) / 2)
        if len(np.unique(y)) == 2
        else None,
        brier=float(np.mean((ps - y) ** 2)) if len(y) else None,
        by_cue={c: [int(positive[cues == c].sum()), int((cues == c).sum())] for c in CONDITIONS},
        false_closed=int(positive[y == 0].sum()),
    )


def grouped_check(x, y):
    # Keep all six windows from each cue and all four adjacent cues in the same fold.
    group = np.repeat(np.arange(4), 4 * WINDOWS)
    parts = []
    for kind in ("regularized", "alpha"):
        values = np.zeros(len(y))
        for j in range(4):
            held = group == j
            model = learn(x[~held], y[~held], kind)
            values[held] = scores(model, kind, x[held])
        parts.append(values)
    return [float(np.mean((ps >= 0.5) == y)) for ps in [parts[0], parts[1], np.mean(parts, axis=0)]]


def recent_test(tests):
    out = {}
    for kind in ("regularized", "movement"):
        results = [pair for t in tests if t["cue"] == "read" for pair in t["calls"][kind]]
        raw = [a for a, _ in results if a is not None]
        finals = [b for _, b in results]
        out[kind] = dict(raw=[sum(raw), len(raw)], calls=[finals.count(k) for k in (0, 1, None)])
    return out


def audit(data):
    p = data["baseline"]
    old = np.asarray(p["blocks"], dtype=float)
    labels = np.asarray(p["labels"])
    if (
        old.shape != (N_TRAIN, WINDOWS, 20)
        or labels.shape != (N_TRAIN,)
        or not np.isfinite(old).all()
        or any(sorted(g) != [0, 0, 1, 1] for g in labels.reshape(4, 4))
    ):
        raise ValueError("Expected the complete balanced guided profile.")
    blocks = data["blocks"]
    if len(blocks) != 16 or any(sum(b["cue"] == c for b in blocks) != 4 for c in CONDITIONS):
        raise ValueError("Movement session is incomplete.")
    values = np.vstack([b["rows"] for b in blocks])
    if values.shape[1] != 26 or not np.isfinite(values).all():
        raise ValueError("Expected saved movement features.")
    rounds = np.repeat(np.arange(16), [len(b["rows"]) for b in blocks])
    cues = np.array([b["cue"] for b in blocks])[rounds]
    y = (cues == "shut").astype(int)
    x, y_old = old.reshape(-1, 20), np.repeat(labels, WINDOWS)
    xx = values[:, :20]
    model = learn(x, y_old, "regularized")
    power = scores(model, "regularized", xx)
    alpha = scores(learn(x, y_old, "alpha"), "alpha", xx)
    blend = (power + alpha) / 2
    mask = motion_mask(values)
    # Separate raw classification from the timed gate. Training rows have no half-second history.
    results = {}
    for label, keep in (("all", np.ones(len(y), bool)), ("screened", ~mask)):
        results[label] = [counts(y[keep], cues[keep], ps[keep]) for ps in (power, alpha, blend)]
    rel = transform(xx, "regularized")
    ear = np.exp(transform(xx, "alpha"))
    beta = np.exp(rel[:, 8:12]).mean(1)
    groups = {
        "open_read": (cues == "read") & (power < 0.5),
        "false_read": (cues == "read") & (power >= 0.5),
        "shut": y == 1,
    }
    signals = {}
    for name, idx in groups.items():
        signals[name] = dict(
            n=int(idx.sum()),
            motion=int(mask[idx].sum()),
            medians=np.median(np.c_[ear, beta][idx], axis=0).tolist() if idx.any() else None,
        )
    # Exact additive change in the fitted linear score, relative to correct reading windows.
    delta = None
    if groups["open_read"].any() and groups["false_read"].any():
        terms = model[0].transform(rel) * model[1].coef_[0]
        diff = terms[groups["false_read"]].mean(0) - terms[groups["open_read"]].mean(0)
        delta = dict(
            theta=float(diff[:4].sum()),
            alpha=float(diff[4:8].sum() + diff[12:].sum()),
            beta=float(diff[8:12].sum()),
        )
    return dict(
        results=results,
        signals=signals,
        contribution=delta,
        original_cv=grouped_check(x, y_old),
        recent=recent_test(data.get("tests", [])),
        rounds=(rounds + 1).tolist(),
        cues=cues.tolist(),
        motion=mask.tolist(),
        power=power.tolist(),
        ear=alpha.tolist(),
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--database",
        type=Path,
        default=Path(os.environ.get("LOCALAPPDATA", ".")) / "CORTEX-X" / "data" / "lab.sqlite",
    )
    parser.add_argument(
        "--report", type=Path, help="Write a private HTML report outside the project."
    )
    args = parser.parse_args()
    result = audit(read_session(args.database))
    if args.report:
        if args.report.suffix.lower() != ".html":
            parser.error("Use an .html report path.")
        template = Path(__file__).with_name("ear_alpha.html").read_text(encoding="utf-8")
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(
            template.replace("__RESULT__", json.dumps(result, allow_nan=False)), encoding="utf-8"
        )
    print(
        json.dumps(
            {k: result[k] for k in ("results", "signals", "contribution", "original_cv", "recent")},
            allow_nan=False,
        )
    )


if __name__ == "__main__":
    main()
