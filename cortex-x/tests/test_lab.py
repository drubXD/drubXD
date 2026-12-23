import asyncio

import numpy as np
import pytest
from fastapi.testclient import TestClient

from backend import server
from backend.dsp import FS, Filter, Simulator, metrics, quality
from backend.lab import Lab
from backend.muse import Frames, decode


def packet(n, value=2048):
    return n.to_bytes(2, "big") + ((value << 12) + value).to_bytes(3, "big") * 6


def test_muse():
    with pytest.raises(ValueError):
        decode(b"bad")
    assert decode(packet(23, 1024))[1].tolist() == [-500] * 12
    f = Frames()
    for n, lost in [(65535, 0), (0, 0), (2, 1)]:
        for c in (1, 0, 3):
            assert f.add(c, packet(n)) is None
        x, gap = f.add(2, packet(n, 3072))
        assert gap == lost and x.shape == (12, 4) and x[0, 2] == 500
        assert f.add(2, packet(n)) is None


def test_spectrum():
    x = np.repeat((20 * np.sin(2 * np.pi * 10 * np.arange(FS * 4) / FS))[:, None], 4, axis=1)
    m = metrics(Filter().apply(x)[-512:], x)
    assert m["peak"] == 10 and m["bands"][2] > 99
    assert quality(x * 0) == ["flat"] * 4
    assert quality(x * 50) == ["noisy"] * 4


@pytest.mark.parametrize("kind", ["logistic", "bayes"])
def test_training(kind, tmp_path):
    db = tmp_path / "data.db"
    lab = Lab(db)
    lab.sim = Simulator(4)
    with pytest.raises(ValueError):
        lab.train(kind)
    for _ in range(4):
        lab.begin()
        for _ in range(96):
            lab.generate(32)
    lab.train(kind)
    assert lab.profile["report"]["score"] >= 0.8
    lab.mode = "closed"
    lab.generate(1024)
    assert lab.prob > 0.5
    lab.store.db.close()
    restored = Lab(db)
    assert restored.model is not None
    restored.reset("Muse 2")
    assert restored.model is None
    restored.begin()
    restored.push(np.zeros((3072, 4)))
    assert not restored.profile["blocks"] and restored.warning
    restored.begin()
    restored.push(np.ones((12, 4)), 1)
    assert restored.trial is None
    restored.store.db.close()


def test_endpoints(tmp_path, monkeypatch):
    monkeypatch.setattr(server, "DATA", tmp_path)
    with TestClient(server.app, base_url=server.URL) as c:
        assert c.post("/api/record", json={}).status_code == 403
        headers = {"X-Cortex": "local"}
        assert (
            c.post(
                "/api/record", json={}, headers=dict(headers, origin="https://example.com")
            ).status_code
            == 403
        )

        def post(action, value=""):
            return c.post("/api/" + action, headers=headers, json={"value": value})

        assert post("record").json()["rec"]
        assert post("scan").status_code == 400
        with c.websocket_connect(
            "/stream", headers={"origin": server.URL, "host": server.HOST}
        ) as ws:
            ws.receive_json()
            assert len(ws.receive_json()["trace"]) > 0
        post("mark", "Blink")
        assert post("stop").status_code == 200
        row = c.get("/api/sessions").json()[0]
        assert row["marks"] == 1 and row["n"] > 0
        csv = c.get("/api/export/1").text
        assert "TP9_uV" in csv and "Blink" in csv
        assert post("ask", "how to connect muse bluetooth").json()["link"] == "connect"
        assert post("ask", "delete my recordings").status_code == 200
        assert len(c.get("/api/sessions").json()) == 1


def test_gaps():
    lab = Lab(":memory:")
    lab.store.start("Muse 2")
    lab.push(np.ones((12, 4)))
    lab.push(np.ones((12, 4)), 2)
    lab.store.stop("interrupted")

    async def get():
        return "".join([s async for s in lab.store.export(1)])

    assert asyncio.run(get()).splitlines()[13].startswith("36,")
    assert lab.store.sessions()[0]["missing"] == 24
