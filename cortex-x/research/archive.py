"""Local SQLite sessions with batched float32 blocks and explicit missing-sample offsets."""

import json
import sqlite3
from datetime import datetime, timezone

import numpy as np

from backend.dsp import CHANNELS, FS


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class Archive:
    def __init__(self, path):
        self.db = sqlite3.connect(path)
        self.db.row_factory = sqlite3.Row
        self.db.executescript("""
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS sessions(id INTEGER PRIMARY KEY, started TEXT, source TEXT,
            status TEXT, n INTEGER DEFAULT 0, missing INTEGER DEFAULT 0, stats TEXT);
        CREATE TABLE IF NOT EXISTS chunks(session INTEGER, pos INTEGER, samples BLOB,
            PRIMARY KEY(session,pos));
        CREATE TABLE IF NOT EXISTS markers(session INTEGER, pos INTEGER, label TEXT);
        CREATE TABLE IF NOT EXISTS profiles(source TEXT PRIMARY KEY, data TEXT);
        UPDATE sessions SET status='interrupted' WHERE status='recording';
        """)
        self.active = None
        self.buffer = []

    def load(self, source):
        row = self.db.execute("SELECT data FROM profiles WHERE source=?", (source,)).fetchone()
        return json.loads(row[0]) if row else dict(blocks=[], report=None)

    def save(self, source, data):
        with self.db:
            self.db.execute(
                "INSERT OR REPLACE INTO profiles VALUES (?,?)", (source, json.dumps(data))
            )

    def start(self, source):
        if self.active:
            raise ValueError("Recording already in progress.")
        with self.db:
            self.active = self.db.execute(
                "INSERT INTO sessions(started,source,status) VALUES (?,?,'recording')",
                (now(), source),
            ).lastrowid
        self.n = self.missing = self.stored = self.windows = 0
        self.sum = np.zeros(5)
        self.buffer = []

    def add(self, x, gap=0):
        if not self.active:
            return
        if gap:
            self.flush()
            self.missing += gap * 12
        self.buffer.append(x)
        self.n += len(x)
        if self.n - self.stored >= FS:
            self.flush()

    def summarize(self, bands):
        if self.active and self.n >= FS * 2:
            self.sum += bands
            self.windows += 1

    def flush(self):
        if not self.buffer:
            return
        data = np.vstack(self.buffer).astype("<f4")
        stats = json.dumps((self.sum / self.windows).round(2).tolist()) if self.windows else None
        with self.db:
            self.db.execute(
                "INSERT INTO chunks VALUES (?,?,?)",
                (self.active, self.stored + self.missing, data.tobytes()),
            )
            self.db.execute(
                "UPDATE sessions SET n=?,missing=?,stats=? WHERE id=?",
                (self.n, self.missing, stats, self.active),
            )
        self.stored = self.n
        self.buffer.clear()

    def mark(self, label):
        if not self.active:
            raise ValueError("Start recording first.")
        with self.db:
            self.db.execute(
                "INSERT INTO markers VALUES (?,?,?)", (self.active, self.n + self.missing, label)
            )

    def stop(self, status="saved"):
        if self.active:
            self.flush()
            with self.db:
                self.db.execute("UPDATE sessions SET status=? WHERE id=?", (status, self.active))
            self.active = None

    def sessions(self):
        rows = self.db.execute("""SELECT *, (SELECT COUNT(*) FROM markers WHERE session=sessions.id) AS marks
                                  FROM sessions ORDER BY id DESC""")
        return [dict(dict(r), stats=json.loads(r["stats"] or "null")) for r in rows]

    async def export(self, sid):
        yield "sample,time_s," + ",".join(c + "_uV" for c in CHANNELS) + ",marker\n"
        marks = {}
        for pos, label in self.db.execute("SELECT pos,label FROM markers WHERE session=?", (sid,)):
            marks.setdefault(pos, []).append(label)
        for pos, blob in self.db.execute(
            "SELECT pos,samples FROM chunks WHERE session=? ORDER BY pos", (sid,)
        ):
            lines = []
            for i, row in enumerate(np.frombuffer(blob, "<f4").reshape(-1, 4), pos):
                vals = ",".join(f"{v:.4f}" for v in row)
                lines.append(f"{i},{i / FS:.7f},{vals}," + "|".join(marks.pop(i, [])) + "\n")
            yield "".join(lines)
        for pos, labels in marks.items():
            yield f"{pos},{pos / FS:.7f},,,,," + "|".join(labels) + "\n"
