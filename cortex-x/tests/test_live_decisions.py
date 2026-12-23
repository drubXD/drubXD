"""Tests for live timing, withholding, visible scores, and switching saved profiles."""

import json

import numpy as np
import pytest

from backend.dsp import FS, Filter, Simulator
from backend.lab import Lab
from ml.guided import KINDS, Decision, comparison, evaluate, models


@pytest.mark.parametrize("p,trend", [(0.8, None), (0.2, "Open")])
def test_display_never_promotes_a_tentative_score(p, trend):
    d = Decision()
    assert d.add(p) is None and d.feedback()["stage"] == "warming"
    assert d.add(p) is None and d.feedback()["trend"] == trend
    assert d.add(p) == p and d.feedback()["stage"] == "decided"
    assert d.add(1 - p) is None and d.feedback()["stage"] == "changing"
    assert d.add(None) is None
    assert d.feedback()["latest"] is None
    assert d.feedback()["trend"] is None
    assert d.feedback()["count"] == 0
    for v in [0.48, 0.49, 0.49]:
        assert d.add(v) is None
    assert d.feedback()["stage"] == "weak"


def test_two_high_scores_after_a_dip_cannot_trigger_closure():
    d = Decision()
    for p in [0.35, 0.95, 0.95]:
        assert d.add(p) is None
        assert d.feedback()["trend"] != "Closed"
    assert d.add(0.9) > 0.65
    assert d.add(None) is None
    for p in [0.9, 0.9]:
        assert d.add(p) is None
        assert d.feedback()["trend"] is None


def test_open_cue_score_burst_stays_unconfirmed():
    d = Decision()
    for p in [0.34, 0.45, 0.10, 0.16, 0.83, 0.86, 0.79, 0.12, 0.12]:
        assert (d.add(p) or 0) < 0.5
        assert d.feedback()["trend"] != "Closed"


class FixedModel:
    def predict_proba(self, values):
        return np.array([[0.85, 0.15]])


def test_exact_clock_on_twelve_sample_frames(monkeypatch):
    lab = Lab(":memory:")
    lab.model = FixedModel()
    windows = []

    def inspect(x):
        windows.append(x.copy())
        return np.ones(20)

    monkeypatch.setattr("backend.lab.features", inspect)
    x = Simulator(5).next(12 * 256, "open")
    entire = Filter().apply(x)
    for piece in np.split(x, len(x) // 12):
        lab.push(piece)
        if len(windows) < 3:
            assert lab.prob is None
    ends = range(2 * FS, len(x) + 1, FS // 2)
    assert len(windows) == len(ends)
    for window, end in zip(windows, ends, strict=True):
        np.testing.assert_allclose(window, entire[end - 2 * FS : end], atol=1e-9)
    assert lab.prob == 0.15
    assert lab.state()["feedback"]["recent"]["decided"] == len(ends) - 2
    lab.push(np.full((72, 4), 999.0))
    assert lab.prob is None and lab.stage == "signal"
    assert lab.state()["feedback"]["latest"] is None
    lab.push(np.zeros((12, 4)), 1)
    assert lab.state()["feedback"]["recent"] == {}
    assert lab.prob is None and not lab.reason
    lab.store.db.close()


def test_eye_motion_revokes_live_call_and_clears_history():
    class AlwaysClosed:
        def predict_proba(self, values):
            return np.array([[0.05, 0.95]])

    lab = Lab(":memory:")
    lab.model = AlwaysClosed()
    sim = Simulator(25)
    lab.push(sim.next(3 * FS, "open"))
    assert lab.prob == 0.95
    x = sim.next(72, "open")
    x[12:48, 1] += 50
    x[12:48, 2] -= 50
    lab.push(x)
    assert lab.artifact == "Possible eye movement"
    assert lab.prob is None and lab.stage == "signal"
    assert lab.state()["feedback"]["count"] == 0
    lab.push(sim.next(2 * FS, "open"))
    assert lab.prob is None
    lab.push(sim.next(2 * FS, "open"))
    assert lab.prob == 0.95
    lab.store.db.close()


def test_unknowns_counted_separately():
    class Demo:
        def predict_proba(self, x):
            return np.array([[0.91, 0.09]] * len(x))

    seq = [[1.0] * 20] * 21
    seq[8] = None
    tests = [evaluate(seq, label, {k: Demo() for k in KINDS}) for label in (1, 0)]
    r = comparison(tests, {k: 0.5 for k in KINDS})["alpha"]
    assert r["breakdown"] == {"warming": 2}
    assert r["issued"] == 8 and r["n"] == 10 and r["skipped"] == 2
    assert sum(r["breakdown"].values()) == r["uncertain"]
    for trial in tests:
        trial.pop("breakdown")
    assert not comparison(tests, {k: 0.5 for k in KINDS})["alpha"]["breakdown"]


def test_alternate_model_reload_and_backup(tmp_path):
    path = tmp_path / "session.db"
    lab = Lab(path)
    d = lab.guide.data
    rng = np.random.default_rng(12)
    x = rng.normal(size=(16, 6, 20))
    for row, lbl in zip(x, d["labels"], strict=True):
        row[:, 8] += lbl * 4
        row[:, 11] += lbl * 4
    d["blocks"] = x.tolist()
    _, d["cv"] = models(d["blocks"], d["labels"], True)
    d["winner"] = "regularized"
    d["tests"] = [
        dict(label=label, valid=6, predictions={k: [[label, label]] * 6 for k in KINDS})
        for label in d["test_labels"]
    ]
    d["results"] = comparison(d["tests"], d["cv"])
    lab.guide.save()
    lab.guide.install()
    assert lab.profile["report"]["kind"] == "regularized"
    for invalid in ("bad", "bayes"):
        with pytest.raises(ValueError):
            lab.guide.install(kind=invalid)
    lab.guide.install(kind="alpha")
    lab.guide.install(kind="alpha")
    assert lab.guide.state()["backupKind"] == "regularized"
    assert lab.guide.data["winner"] == "regularized"
    assert lab.model.n_features_in_ == 2
    assert lab.profile["report"]["kind"] == "alpha"
    assert lab.prob is None
    lab.store.db.close()
    lab = Lab(path)
    assert lab.profile["report"]["kind"] == "alpha" and lab.guide.state()["installed"]
    assert lab.model.n_features_in_ == 2
    lab.guide.install(restore=True)
    assert lab.profile["report"]["kind"] == "regularized"
    assert lab.guide.state()["backupKind"] == "alpha"
    lab.guide.install(kind="gaussian")
    assert lab.model.n_features_in_ == 5
    assert lab.profile["report"]["kind"] == "gaussian"
    lab.reset("Muse 2", "mock")
    assert lab.model is None and not lab.guide.data["results"]
    json.dumps(lab.state(), allow_nan=False)
    lab.store.db.close()


def test_control_scores_include_weak_predictions_once_and_ignore_rejected_windows():
    class Weak:
        def predict_proba(self, values):
            return np.array([[0.46, 0.54]])

    lab = Lab(":memory:")
    lab.model = Weak()
    try:
        for frame in np.split(Simulator(5).next(6 * FS, "open"), 128):
            lab.push(frame)
        assert lab.prob is None
        expected = [(end, 0.54) for end in range(2 * FS, 6 * FS + 1, FS // 2)]
        assert lab.state()["feedback"]["controlScores"] == expected
        lab.push(np.full((FS // 2, 4), 999.0))
        assert lab.state()["feedback"]["controlScores"] == expected
        lab.push(np.zeros((12, 4)), 1)
        assert lab.state()["feedback"]["controlScores"] == []
    finally:
        lab.store.db.close()
