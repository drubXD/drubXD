"""Resumable four-condition protocol, independent of the original guided session."""

import asyncio
import logging
import random
from collections import Counter

import numpy as np

from backend.dsp import FS
from ml import movement as ml
from ml.guided import STEP, screen
from research.archive import now


def schedule(sets):
    order = []
    rng = random.SystemRandom()
    for _ in range(sets):
        cues = list(ml.CONDITIONS)
        while True:
            rng.shuffle(cues)
            if not order or cues[0] != order[-1]:
                break
        order.extend(cues)
    return order


class Movement:
    def __init__(self, guide):
        self.g = guide
        self.lab = guide.lab
        self.key = "Movement/" + guide.source
        self.data = self.lab.store.load(self.key)
        self.running = False
        self.cue = None
        self.note = ""
        self.testing = False

    def state(self):
        d = self.data
        return dict(
            active=self.running,
            cue=self.cue,
            testing=self.testing,
            training=len(d["blocks"]),
            trials=len(d.get("tests", [])),
            results=d.get("results", {}),
            saved="baseline" in d,
            note=self.note,
            skips=d.get("skips", {}),
            available=self.lab.profile.get("report") is not None
            and self.lab.profile["report"]["kind"] == "regularized",
            reading=self.reading if self.cue == "read" else 0,
        )

    def save(self):
        self.data["updated"] = now()
        self.lab.store.save(self.key, self.data)

    def start(self, action):
        g = self.g
        d = self.data
        if action == "retest":
            if not d.get("results"):
                raise ValueError("Finish the comparison first.")
            self.lab.store.save(self.key + "/" + d["updated"], d)
            d.update(tests=[], test_order=schedule(2), results={})
        elif action == "new" or (action == "start" and "baseline" not in d):
            if not self.state()["available"] or self.lab.profile.get("version") != 2:
                raise ValueError("Activate guided Relative power first.")
            if "baseline" in d:
                self.lab.store.save(self.key + "/" + d["updated"], d)
            self.data = d = dict(
                baseline=self.lab.store.load(g.source),
                blocks=[],
                tests=[],
                order=schedule(4),
                test_order=schedule(2),
                results={},
                skips={},
            )
        elif action != "start" or d.get("results"):
            raise ValueError("Choose a new calibration or fresh test.")
        self.save()
        self.testing = len(d["blocks"]) == 16
        self.running = g.active = True
        g.phase = "starting"
        self.note = g.message = self.lab.warning = ""
        self.lab.clear_prediction()
        g.task = asyncio.create_task(self.run())

    def push(self, raw, filtered):
        g = self.g
        g.raw.append(raw)
        g.filtered.append(filtered)
        g.elapsed += len(raw)
        while g.elapsed >= g.next_at:
            end = g.next_at
            a = np.vstack(g.raw)[end - 2 * FS : end]
            b = np.vstack(g.filtered)[end - 2 * FS : end]
            reason = screen(a, b)
            if reason and reason != ml.MOTION:
                self.rejected[reason] += 1
                self.steps.append(None)
                g.message = reason
            else:
                self.steps.append((ml.vector(b).tolist(), reason == ml.MOTION))
                g.accepted += 1
                g.message = ""
            if end >= (13 if self.testing else 12) * FS:
                g.capturing = False
                g.event.set()
                return
            g.next_at += STEP if self.testing else 2 * FS

    async def run(self):
        g = self.g
        d = self.data
        order = d["test_order" if self.testing else "order"]
        rounds = d["tests" if self.testing else "blocks"]
        retry = False
        try:
            if self.testing:
                models = await asyncio.to_thread(ml.estimators, d)
            if g.phase != "pausing":
                await g.cue("movement_start")
            while g.phase != "pausing" and len(rounds) < len(order):
                self.cue = order[len(rounds)]
                self.reading = (4 if self.testing else 0) + order[: len(rounds)].count("read")
                g.target = int(self.cue == "shut")
                g.phase = "cue"
                g.elapsed = g.accepted = 0
                g.next_at = 4 * FS
                g.raw, g.filtered, self.steps = [], [], []
                self.rejected = Counter()
                g.message = ""
                await g.cue(self.cue)
                if g.phase == "pausing":
                    break
                g.phase = "testing" if self.testing else "training"
                g.event.clear()
                g.capturing = True
                await asyncio.wait_for(g.event.wait(), timeout=32)
                if g.phase == "pausing":
                    break
                d["skips"] = dict(Counter(d["skips"]) + self.rejected)
                if self.testing:
                    rounds.append(ml.evaluate(self.cue, self.steps, models))
                elif g.accepted >= 3:
                    rounds.append(
                        dict(cue=self.cue, rows=[v[0] for v in self.steps if v is not None])
                    )
                elif retry:
                    g.pause("Check sensor contact, then resume this round.")
                else:
                    retry = True
                    self.save()
                    await g.cue("movement_repeat")
                    continue
                retry = False
                self.save()
            self.cue = g.target = None
            if g.phase == "pausing":
                self.note = g.message
                await g.cue("pause")
                return
            g.phase = "scoring"
            if self.testing:
                d["results"] = ml.compare(d["tests"])
            else:
                await asyncio.to_thread(ml.fit, d["blocks"])
            self.save()
            await g.cue("done" if self.testing else "break")
        except Exception:
            logging.exception("Movement calibration stopped")
            self.note = "Check the signal and speakers. Resume from the last saved round."
            try:
                await g.cue("retry")
            except Exception:
                logging.exception("No voice")
        finally:
            self.running = g.active = g.capturing = False
            self.cue = g.target = None
            g.raw, g.filtered, self.steps = [], [], []
            g.elapsed = g.accepted = 0
            g.phase = "idle"
            g.message = ""
            if self.lab.guide is g:
                self.lab.clear_prediction()

    def install(self, kind):
        d = self.data
        if "baseline" not in d or kind not in ml.KINDS:
            raise ValueError("No matching profile.")
        if kind == "regularized":
            profile = d["baseline"]
        else:
            report = d["results"].get(kind)
            if not report or not report["eligible"]:
                raise ValueError("Repeat the fresh comparison first.")
            profile = dict(blocks=d["blocks"], report=report, updated=now(), version=3)
        if self.lab.profile == profile:
            return
        self.g.back_up()
        self.lab.store.save(self.g.source, profile)
        self.lab.load_profile()
