"""A source-specific resumable calibration and a separate prospective test."""

import asyncio
import logging
import random
from collections import Counter

import numpy as np

from backend.dsp import FS, features
from backend.movement import Movement
from backend.voice import speak
from ml.guided import KINDS, N_TEST, N_TRAIN, STEP, WINDOWS, comparison, evaluate, models, screen
from research.archive import now


def schedule(count):
    labels = []
    for _ in range(count // 4):
        group = [0, 0, 1, 1]
        while True:
            random.SystemRandom().shuffle(group)
            trial = labels[-2:] + group
            if not any(a == b == c for a, b, c in zip(trial, trial[1:], trial[2:])):
                break
        labels += group
    return labels


def draft():
    return dict(
        blocks=[],
        report=None,
        labels=schedule(N_TRAIN),
        test_labels=schedule(N_TEST),
        tests=[],
        reasons={},
        attempts=0,
        cv={},
        winner=None,
        results={},
        updated=None,
    )


class Guide:
    def __init__(self, lab):
        self.lab = lab
        self.source = lab.source
        self.key = "Guided/" + lab.source
        saved = lab.store.load(self.key)
        self.data = saved if "labels" in saved else draft()
        self.active = False
        self.audio = False
        self.phase = "idle"
        self.message = ""
        self.target = None
        self.accepted = 0
        self.elapsed = 0
        self.capturing = False
        self.event = asyncio.Event()
        self.task = None
        self.estimators = {}
        self.movement = Movement(self)
        backup = lab.store.load("Backup/" + self.source)
        self.backup = bool(backup["blocks"])
        self.backup_kind = (backup.get("report") or {}).get("kind")

    def save(self):
        self.data["updated"] = now()
        self.lab.store.save(self.key, self.data)

    def state(self):
        d = self.data
        return dict(
            movement=self.movement.state(),
            active=self.active,
            audio=self.audio,
            phase=self.phase,
            message=self.message,
            target=self.target,
            elapsed=self.elapsed / FS,
            accepted=self.accepted,
            training=len(d["blocks"]),
            testing=len(d["tests"]),
            reasons=d["reasons"],
            cv=d["cv"],
            winner=d["winner"],
            results=d["results"],
            updated=d["updated"],
            backup=self.backup,
            backupKind=self.backup_kind,
            installed=bool(d["updated"] and self.lab.profile.get("guided_id") == d["updated"]),
        )

    def start(self, action, movement=False):
        if (
            self.active
            or self.audio
            or self.lab.store.active
            or self.lab.trial is not None
            or self.lab.busy
        ):
            raise ValueError("Finish the active operation first.")
        if self.source not in ("Simulation", "Muse 2"):
            raise ValueError("Connect a signal first.")
        if action not in ("start", "new", "retest"):
            raise ValueError("Unknown guide action.")
        if self.source == "Muse 2":
            if len(self.lab.raw) < FS * 2 or screen(
                self.lab.raw[-FS * 2 :], self.lab.filtered[-FS * 2 :]
            ):
                raise ValueError("Wait for two clean seconds on all four sensors, then try again.")
        if movement:
            return self.movement.start(action)
        if action == "new":
            self.lab.store.save(self.key + "/" + str(self.data["updated"]), self.data)
            self.data = draft()
            self.estimators = {}
        elif action == "retest":
            if not self.data["results"]:
                raise ValueError("Finish the first comparison.")
            self.lab.store.save(self.key + "/" + str(self.data["updated"]), self.data)
            self.data.update(tests=[], test_labels=schedule(N_TEST), results={})
        elif self.data["results"]:
            raise ValueError("Select a fresh test or a new calibration.")
        self.save()
        self.active = True
        self.phase = "starting"
        self.message = self.lab.warning = ""
        self.lab.clear_prediction()
        self.task = asyncio.create_task(self.run())

    def pause(self, message="Paused. Completed rounds are saved."):
        if self.active:
            self.capturing = False
            self.phase = "pausing"
            self.message = message
            self.event.set()

    def push(self, raw, filtered):
        if not self.capturing:
            return
        if self.movement.running:
            return self.movement.push(raw, filtered)
        self.raw.append(raw)
        self.filtered.append(filtered)
        self.elapsed += len(raw)
        while self.elapsed >= self.next_at:
            end = self.next_at
            a = np.vstack(self.raw)[end - 2 * FS : end]
            b = np.vstack(self.filtered)[end - 2 * FS : end]
            reason = screen(a, b)
            value = None if reason else features(b).tolist()
            if self.testing:
                self.steps.append(value)
            if (end - 4 * FS) % (2 * FS) == 0:
                self.attempts += 1
                if reason:
                    self.rejected[reason] += 1
                    self.message = reason + " · window skipped"
                else:
                    self.clean.append(value)
                    self.accepted += 1
                    self.message = ""
                if self.accepted == WINDOWS or self.attempts >= (
                    WINDOWS if self.testing else WINDOWS + 4
                ):
                    self.capturing = False
                    self.event.set()
                    return
            self.next_at += STEP if self.testing else 2 * FS

    async def cue(self, key):
        self.audio = True
        try:
            await speak(key)
        finally:
            self.audio = False

    async def run(self):
        d = self.data
        self.testing = len(d["blocks"]) == N_TRAIN
        labels = d["test_labels"] if self.testing else d["labels"]
        blocks = d["tests"] if self.testing else d["blocks"]
        try:
            if self.testing and not d["winner"]:
                self.estimators, d["cv"] = await asyncio.to_thread(
                    models, d["blocks"], d["labels"], True
                )
                d["winner"] = max(d["cv"], key=d["cv"].get)
                self.save()
            if self.testing and not self.estimators:
                self.estimators, _ = await asyncio.to_thread(models, d["blocks"], d["labels"])
            if self.phase != "pausing" and len(blocks) < len(labels):
                await self.cue("start")
            while self.phase != "pausing" and len(blocks) < len(labels):
                self.target = labels[len(blocks)]
                self.message = ""
                self.phase = "cue"
                self.elapsed = self.attempts = self.accepted = 0
                self.raw, self.filtered, self.steps, self.clean = [], [], [], []
                self.rejected = Counter()
                self.next_at = 4 * FS
                await self.cue("closed" if self.target else "open")
                if self.phase == "pausing":
                    break
                self.event.clear()
                self.phase = "testing" if self.testing else "training"
                self.capturing = True
                await asyncio.wait_for(self.event.wait(), timeout=32)
                if self.phase == "pausing":
                    break
                d["attempts"] += self.attempts
                d["reasons"] = dict(Counter(d["reasons"]) + self.rejected)
                if self.testing:
                    blocks.append(evaluate(self.steps, self.target, self.estimators))
                elif self.accepted == WINDOWS:
                    blocks.append(self.clean)
                else:
                    self.pause(
                        "Several windows failed. Rest, check sensor fit and resume this round."
                    )
                self.save()
            self.target = None
            if self.phase == "pausing":
                await self.cue(
                    "retry" if self.message and not self.message.startswith("Paused") else "pause"
                )
                return
            self.phase = "scoring"
            self.message = ""
            if self.testing:
                d["results"] = comparison(d["tests"], d["cv"])
            else:
                self.estimators, d["cv"] = await asyncio.to_thread(
                    models, d["blocks"], d["labels"], True
                )
                d["winner"] = max(d["cv"], key=d["cv"].get)
            self.save()
            await self.cue("done" if self.testing else "break")
        except Exception:
            logging.exception("Guided session interrupted")
            self.message = (
                "Session paused. Check audio and signal, then resume. Completed rounds are saved."
            )
            try:
                await self.cue("retry")
            except Exception:
                logging.exception("Voice unavailable")
        finally:
            self.active = self.capturing = False
            self.phase = "idle"
            self.target = None
            self.raw, self.filtered = [], []
            self.elapsed = self.accepted = 0
            if self.lab.guide is self:
                self.lab.clear_prediction()

    def back_up(self):
        profile = self.lab.profile
        if profile["blocks"]:
            self.lab.store.save("Backup/" + self.source, profile)
            self.backup = True
            self.backup_kind = (profile.get("report") or {}).get("kind")

    def install(self, restore=False, kind=""):
        if (
            self.active
            or self.audio
            or self.lab.trial is not None
            or self.lab.busy
            or self.lab.store.active
        ):
            raise ValueError("Finish the active operation first.")
        if self.source not in ("Muse 2", "Simulation"):
            raise ValueError("Connect a signal first.")
        key = "Backup/" + self.source
        if restore:
            if not self.backup:
                raise ValueError("No backup for this source.")
            profile = self.lab.store.load(key)
        else:
            d = self.data
            kind = kind or d["winner"]
            if kind not in KINDS:
                raise ValueError("Choose an evaluated model.")
            if self.state()["installed"] and self.lab.profile["report"]["kind"] == kind:
                return
            report = d["results"].get(kind)
            if not report or not report["eligible"]:
                raise ValueError("Not enough clean decisions in both conditions. Run a fresh test.")
            profile = dict(
                blocks=d["blocks"],
                labels=d["labels"],
                report=report,
                updated=now(),
                guided_id=d["updated"],
                version=2,
            )
        self.back_up()
        self.lab.store.save(self.source, profile)
        self.lab.load_profile()
