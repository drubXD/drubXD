"""Muse 2 legacy four-characteristic BLE stream. No pairing or address entry."""

import asyncio
import secrets
import time
from functools import partial

import numpy as np
from bleak import BleakClient, BleakScanner


def uuid(n):
    return f"273e{n:04x}-4c4d-454d-96be-f03bac821358"


def decode(packet):
    if len(packet) != 20:
        raise ValueError("Expected a 20-byte EEG notification.")
    seq = int.from_bytes(packet[:2], "big")
    a, b, c = np.frombuffer(packet[2:], dtype=np.uint8).astype(int).reshape(-1, 3).T
    raw = np.column_stack([(a << 4) | (b >> 4), ((b & 15) << 8) | c])
    return seq, (raw.ravel() - 2048) * (1000 / 2048)


class Frames:
    def __init__(self):
        self.pending = {}
        self.last = None

    def add(self, channel, packet):
        seq, values = decode(packet)
        if self.last is not None and (seq - self.last) % 65536 not in range(1, 32768):
            return None
        part = self.pending.setdefault(seq, {})
        part[channel] = values
        while len(self.pending) > 16:
            self.pending.pop(next(iter(self.pending)))
        if len(part) == 4:
            gap = 0 if self.last is None else (seq - self.last - 1) % 65536
            self.last = seq
            self.pending.pop(seq, None)
            return np.column_stack([part[i] for i in range(4)]), gap
        return None


class Muse:
    def __init__(self):
        self.client = None
        self.devices = {}
        self.last = 0

    async def scan(self):
        self.devices = {}
        for device, adv in (await BleakScanner.discover(timeout=6, return_adv=True)).values():
            name = adv.local_name or device.name or ""
            if (
                name.lower().startswith("muse")
                or "0000fe8d-0000-1000-8000-00805f9b34fb" in adv.service_uuids
            ):
                self.devices[secrets.token_hex(6)] = (device, name or "Muse", adv.rssi)
        return [dict(id=k, name=n, rssi=r) for k, (_, n, r) in self.devices.items()]

    async def command(self, text):
        b = (text + "\n").encode("ascii")
        char = self.client.services.get_characteristic(uuid(1))
        if not char:
            raise ValueError("Muse control channel unavailable.")
        await self.client.write_gatt_char(
            char, bytes([len(b)]) + b, response="write" in char.properties
        )

    async def connect(self, key, sink):
        if key not in self.devices:
            raise ValueError("Scan again and select your Muse.")
        device, name, _ = self.devices[key]
        self.client = client = BleakClient(device, timeout=12)
        frames, ready = Frames(), asyncio.Event()
        await client.connect()

        def notify(channel, _, data):
            if self.client is not client or len(data) != 20:
                return
            frame = frames.add(channel, data)
            if frame is not None:
                self.last = time.monotonic()
                if ready.is_set():
                    sink(*frame)
                ready.set()

        await self.command("h")
        for i in range(4):
            await client.start_notify(uuid(i + 3), partial(notify, i))
        for code in ("s", "p21", "d"):
            await self.command(code)
            await asyncio.sleep(0.1)
        await asyncio.wait_for(ready.wait(), 8)
        return name

    async def close(self):
        client = self.client
        if client:
            try:
                if client.is_connected:
                    await asyncio.wait_for(self.command("h"), 2)
            except Exception:
                pass
            finally:
                self.client = None
                try:
                    await asyncio.wait_for(client.disconnect(), 4)
                except Exception:
                    pass
