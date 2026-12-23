import asyncio
import json
from collections import Counter

import pytest

from backend import guide
from backend.dsp import FS, Simulator
from backend.lab import Lab
from ml import movement as ml


def test_only_open_can_use_a_possible_movement():
    assert ml.usable(0.1, True, "movement") == 0.1
    assert ml.usable(0.1, True, "regularized") is None
    assert ml.usable(0.5, True, "movement") is None
    assert ml.usable(0.9, True, "movement") is None
    assert ml.usable(0.9, False, "movement") == 0.9


def test_missing_windows_do_not_disappear():
    tests = [
        ml.evaluate(cue, [None] * 19, {kind: None for kind in ml.KINDS})
        for cue in ml.CONDITIONS * 2
    ]
    for r in ml.compare(tests).values():
        assert r["total"] == r["skipped"] == 40 and not r["eligible"]
        assert r["issued"] == 0 and r["score"] is None


def test_personal_session_persistence_and_backup(tmp_path, monkeypatch):
    async def quiet(key):
        await asyncio.sleep(0)

    monkeypatch.setattr(guide, "speak", quiet)

    async def advance(lab, limit=None):
        g = lab.guide
        for _ in range(1500):
            if not g.active:
                return
            if g.capturing:
                if limit and g.movement.state()["training"] == limit:
                    g.pause()
                else:
                    lab.generate(14 * FS)
            await asyncio.sleep(0.003)
        raise RuntimeError("timed out")

    async def run():
        path = tmp_path / "sim.db"
        lab = Lab(path)
        lab.sim = Simulator(15)
        g = lab.guide
        with pytest.raises(ValueError):
            g.start("start", True)
        g.start("start")
        await advance(lab)
        g.start("start")
        await advance(lab)
        g.install(kind="regularized")
        before = lab.profile.copy()
        g.start("start", True)
        await advance(lab, 2)
        assert g.movement.state()["training"] == 2
        assert g.movement.data["baseline"] == before
        lab.store.db.close()
        lab = Lab(path)
        lab.sim = Simulator(6)
        g = lab.guide
        g.start("start", True)
        await advance(lab)
        m = g.movement
        assert m.state()["training"] == 16 and m.state()["trials"] == 0 and not m.state()["results"]
        assert Counter(b["cue"] for b in m.data["blocks"]) == Counter(ml.CONDITIONS * 4)
        with pytest.raises(ValueError):
            m.install("movement")
        training = json.dumps(m.data["blocks"])
        g.start("start", True)
        await advance(lab)
        assert json.dumps(m.data["blocks"]) == training
        assert lab.profile == before
        assert m.state()["trials"] == 8
        assert "hybrid" in m.state()["results"]
        with pytest.raises(ValueError):
            m.install("hybrid")
        for r in m.state()["results"].values():
            assert r["total"] == 40 and r["score"] > 0.85
            assert r["eligible"] == (r["kind"] != "hybrid")
            assert r["issued"] == r["correct"] + r["falseClosed"] + r["missed"]
            assert all(sum(row) == 10 for row in r["byCue"].values())
        m.install("movement")
        assert lab.profile["version"] == 3 and g.backup_kind == "regularized"
        lab.store.db.close()
        lab = Lab(path)
        lab.mode = "closed"
        lab.sim = Simulator(26)
        lab.generate(6 * FS)
        assert lab.prob is not None and lab.prob > 0.65
        json.dumps(lab.state(), allow_nan=False)
        lab.guide.movement.install("regularized")
        assert lab.profile == before
        assert lab.guide.movement.data["baseline"] == before
        lab.store.db.close()

    asyncio.run(run())


def test_hybrid_uses_identical_mask_and_blends_before_smoothing(monkeypatch):
    import numpy as np

    class Demo:
        def predict_proba(self, x):
            return np.tile([0.1, 0.9], (len(x), 1))

    def score(model, kind, rows):
        return np.full(len(rows), 0.9 if kind == "regularized" else 0.2)

    monkeypatch.setattr(ml, "scores", score)
    models = dict(regularized=Demo(), movement=Demo(), alpha=Demo())
    steps = [([1.0] * 26, False)] * 19
    steps[6] = ([1.0] * 26, True)
    steps[10] = None
    test = ml.evaluate("read", steps, models)
    assert test["calls"]["regularized"] == [[1, 1], [1, None], [None, None], [1, 1], [1, 1]]
    assert test["calls"]["hybrid"] == [[1, None], [1, None], [None, None], [1, None], [1, None]]
    historic = ml.evaluate("read", steps, {k: models[k] for k in ml.KINDS})
    assert "hybrid" not in ml.compare([historic, test])
