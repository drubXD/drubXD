"""Adapter tests use fabricated packet bytes only. They do not test a radio or headset."""

import asyncio
import time
from types import SimpleNamespace

import numpy as np

from backend import muse
from backend.lab import Lab
from ml.assistant import answer


class DeviceDouble:
    def __init__(self, device, timeout):
        self.services = SimpleNamespace(
            get_characteristic=lambda _: SimpleNamespace(properties=["write-without-response"])
        )
        self.is_connected = False
        self.subscribers = {}
        self.writes = []

    async def connect(self):
        self.is_connected = True

    async def start_notify(self, key, callback):
        self.subscribers[key] = callback

    async def write_gatt_char(self, char, data, response):
        self.writes.append(data)
        assert data[0] == len(data) - 1 and data[-1] == 10 and not response

    def emit(self, seq, channel):
        payload = seq.to_bytes(2, "big") + bytes.fromhex("800800") * 6
        self.subscribers[muse.uuid(channel + 3)](None, payload)

    async def disconnect(self):
        self.is_connected = False


def test_no_premature_live_state(monkeypatch):
    monkeypatch.setattr(muse, "BleakClient", DeviceDouble)

    async def run():
        radio = muse.Muse()
        radio.devices["mock"] = (object(), "Mock", -40)
        frames = []
        task = asyncio.create_task(radio.connect("mock", lambda x, gap: frames.append((x, gap))))
        await asyncio.sleep(0.4)
        client = radio.client
        assert client.writes == [b"\x02h\n", b"\x02s\n", b"\x04p21\n", b"\x02d\n"]
        for channel in [0, 2, 3]:
            client.emit(30, channel)
        await asyncio.sleep(0.01)
        assert not task.done()
        client.emit(30, 1)
        assert await asyncio.wait_for(task, 2) == "Mock"
        for channel in [1, 3, 0, 2]:
            client.emit(32, channel)
        assert len(frames) == 1 and frames[0][1] == 1
        assert np.all(frames[0][0] == 0)
        await radio.close()
        assert not client.is_connected
        for channel in range(4):
            client.emit(33, channel)
        assert len(frames) == 1

    asyncio.run(run())


def test_dropout_stops_without_simulation(tmp_path):
    async def run():
        lab = Lab(tmp_path / "test.db")
        lab.reset("Muse 2", "Mock")
        lab.store.start(lab.source)
        lab.muse.last = time.monotonic() - 4
        lab.receive(np.ones((12, 4)))
        task = asyncio.create_task(lab.run())
        await asyncio.sleep(0.2)
        assert lab.source == "Disconnected" and lab.total == 0
        assert lab.store.active is None
        row = lab.store.sessions()[0]
        assert (row["n"], row["source"], row["status"]) == (12, "Muse 2", "interrupted")
        task.cancel()
        lab.store.db.close()

    asyncio.run(run())


def test_read_only_guide():
    lab = Lab(":memory:")
    lab.generate(512)
    state = lab.state()
    assert "cannot perform" in answer("email or delete all recordings", state)[0]
    assert "8–13" in answer("what does alpha mean", state)[0]
    assert answer("How do I calibrate?", state)[1] == "calibration"
    assert answer("What is my model accuracy?", state)[1] == "models"
    assert not lab.store.sessions()
    lab.store.db.close()


def test_analysis_clock():
    lab = Lab(":memory:")
    ticks = []
    for _ in range(256):
        lab.generate(16)
        pos = lab.state()["analyzed"]
        if pos and (not ticks or ticks[-1] != pos):
            ticks.append(pos)
    assert ticks == list(range(512, 4097, 64))
    lab.store.db.close()
