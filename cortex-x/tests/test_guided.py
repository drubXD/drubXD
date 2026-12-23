import asyncio
import json

import numpy as np
import pytest

from backend import guide
from backend.dsp import FS, Simulator
from backend.lab import Lab
from ml.guided import KINDS, Decision, comparison, evaluate, screen


def test_gate():
    d = Decision()
    assert [d.add(0.93) for _ in range(3)] == [None, None, 0.93]
    assert d.add(0.01) is None
    assert d.add(None) is None
    assert [d.add(0.03) for _ in range(3)] == [None, None, 0.03]
    for _ in range(10):
        assert d.add(0.5) is None


def test_artifacts():
    x = np.random.default_rng(321).normal(size=(512, 4))
    assert not screen(x, x)
    before = x.copy()
    x[99, 2] = 100
    assert "sharp step" in screen(x, x)
    x = before.copy()
    x[:, 2] += 28 * np.sin(2 * np.pi * np.arange(512) / 12)
    assert "21.33" in screen(x, x)
    x = before.copy()
    x[:, 1] = np.where(np.arange(512) % 2, 12, -12)
    assert "fast" in screen(x, x)


@pytest.mark.parametrize("pattern", [[0, 1, -1, 0], [-1, 0, 0, -1], [0, 1, 1, 0]])
def test_small_rapid_excursions_pause_scoring(pattern):
    x = np.random.default_rng(41).normal(size=(2 * FS, 4))
    # Below the per-channel limits. A gradual change alone should pass.
    slow = x + np.linspace(-43, 43, len(x))[:, None] * pattern
    assert not screen(slow, slow)
    rapid = x + 43 * np.tanh((np.arange(len(x)) - 256) / 5)[:, None] * pattern
    assert screen(rapid, rapid) == "Possible eye movement"


def test_missing_class():
    tests = [evaluate([None] * 21, 0, {k: None for k in KINDS})]
    result = comparison(tests, {k: 0.6 for k in tests[0]["predictions"]})
    for r in result.values():
        assert r["skipped"] == 6 and r["score"] is None and not r["eligible"]
    json.dumps(result, allow_nan=False)


async def quiet(key):
    await asyncio.sleep(0)


async def advance(lab):
    for _ in range(500):
        if not lab.guide.active:
            return
        if lab.guide.capturing:
            lab.generate(14 * FS)
        await asyncio.sleep(0.003)
    raise RuntimeError("Guide stalled")


def test_independent_test_and_restore(tmp_path, monkeypatch):
    monkeypatch.setattr(guide, "speak", quiet)

    async def run():
        path = tmp_path / "mock.db"
        lab = Lab(path)
        lab.sim = Simulator(4)
        for _ in range(4):
            lab.begin()
            lab.generate(12 * FS)
        lab.train("bayes")
        old = lab.profile.copy()
        g = lab.guide
        g.start("start")
        with pytest.raises(ValueError):
            lab.switchable()
        await advance(lab)
        assert not g.message
        assert len(g.data["blocks"]) == 16
        assert len(g.data["cv"]) == 3 and g.data["winner"]
        assert not g.data["results"] and lab.profile == old
        with pytest.raises(ValueError):
            g.install()
        winner = g.data["winner"]
        lab.store.db.close()
        lab = Lab(path)
        g = lab.guide
        g.start("start")
        await advance(lab)
        assert not g.message
        assert winner == g.data["winner"]
        assert len(g.data["tests"]) == 8
        assert len(g.data["results"]) == 3
        for row in g.data["results"].values():
            assert row["n"] == 48 and row["score"] > 0.9
            assert row["uncertain"] >= 8
            assert row["eligible"] and row["issued"] + row["uncertain"] == 48
        assert lab.profile == old
        g.install()
        assert g.state()["installed"]
        lab.mode = "closed"
        lab.generate(5 * FS)
        assert lab.prob is not None and lab.prob > 0.65
        lab.store.db.close()
        lab = Lab(path)
        assert lab.model and lab.guide.state()["installed"]
        lab.guide.install(True)
        assert lab.profile == old
        lab.reset("Muse 2", "Mock")
        assert not lab.profile["blocks"] and not lab.guide.data["blocks"]
        lab.store.db.close()

    asyncio.run(run())


def test_gap_pause_and_recovery(monkeypatch):
    monkeypatch.setattr(guide, "speak", quiet)

    async def ready(g, count):
        for _ in range(100):
            if g.capturing and len(g.data["blocks"]) == count:
                return
            await asyncio.sleep(0.005)
        raise AssertionError((g.state(), g.data["reasons"]))

    async def run():
        lab = Lab(":memory:")
        g = lab.guide
        g.start("start")
        await ready(g, 0)
        lab.generate(14 * FS)
        await ready(g, 1)
        assert len(g.data["blocks"]) == 1
        lab.push(np.ones((12, 4)), gap=1)
        await g.task
        assert "gap" in g.message and not g.active
        lab.reset("Simulation")
        assert len(lab.guide.data["blocks"]) == 1
        g = lab.guide
        g.start("start")
        await ready(g, 1)
        lab.push(np.zeros((FS * 22, 4)))
        await g.task
        assert not g.active and len(g.data["blocks"]) == 1 and sum(g.data["reasons"].values()) == 10
        g.start("start")
        g.pause()
        await g.task
        assert not g.active and not g.capturing
        lab.store.db.close()

    asyncio.run(run())
