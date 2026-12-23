import asyncio
import logging
import time
from collections import Counter, deque

import numpy as np

from backend.dsp import FS, Filter, Simulator, features, metrics, quality
from backend.guide import Guide
from backend.muse import Muse
from ml import movement
from ml.classifier import LABELS, fit
from ml.guided import STEP, WINDOWS, Decision, learn, scores, screen
from research.archive import Archive, now

TRIAL = 12 * FS


class Lab:
    def __init__(self, path):
        self.store = Archive(path)
        self.muse = Muse()
        self.sim = Simulator()
        self.mode = "cycle"
        self.busy = ""
        self.warning = ""
        self.serial = 0
        self.reset("Simulation")

    def reset(self, source, name=""):
        if hasattr(self, "guide"):
            self.guide.pause("Stream changed. Open your eyes and reconnect.")
        self.source, self.name = source, name
        self.serial += 1
        self.total = self.gaps = self.processed = 0
        self.trial = None
        self.clear_window()
        self.guide = Guide(self)
        self.load_profile()

    def load_profile(self):
        self.clear_prediction()
        self.profile = self.store.load(self.source)
        report = self.profile["report"]
        if self.profile.get("version") == 3:
            self.model = movement.fit(self.profile["blocks"])
        elif self.profile.get("version") == 2:
            self.model = learn(
                np.vstack(self.profile["blocks"]),
                np.repeat(self.profile["labels"], WINDOWS),
                report["kind"],
            )
        else:
            self.model = fit(self.profile["blocks"], report["kind"])[0] if report else None

    def clear_prediction(self):
        self.prob = None
        self.next_score = self.total + 2 * FS
        self.decision = Decision()
        self.recent = deque(maxlen=60)
        # Sample indices let both hands-free tools count a score once across repeated
        # websocket frames. Keep a little over one interval in memory only.
        self.control_scores = deque(maxlen=14)
        self.stage = "waiting"
        self.reason = ""
        self.artifact = ""

    def inhibit(self, stage, reason):
        self.decision.add(None)
        self.prob = None
        self.stage = stage
        self.reason = reason

    def predict(self):
        """Use the same two-second windows and half-second stride as the guided test."""
        if self.guide.active or self.trial is not None or self.model is None:
            self.control_scores.clear()
            self.inhibit("inactive", "Collecting trials" if self.model else "Train a model")
            self.next_score = self.total + STEP
            return
        while self.next_score <= self.total:
            stop = len(self.raw) - (self.total - self.next_score)
            self.next_score += STEP
            if stop < 2 * FS:
                self.inhibit("waiting", "Waiting for a full window")
                continue
            window = self.filtered[stop - 2 * FS : stop]
            personal = self.profile.get("version") == 3
            problem = screen(self.raw[stop - 2 * FS : stop], window)
            if self.artifact and (not problem or self.artifact != movement.MOTION):
                problem = self.artifact
            moving = personal and problem == movement.MOTION
            if moving:
                problem = ""
            if problem:
                self.inhibit("signal", problem)
            else:
                if personal:
                    x = movement.design([movement.vector(window)])
                    p = movement.usable(self.model.predict_proba(x)[0, 1], moving, "movement")
                    if p is None:
                        self.inhibit("signal", movement.MOTION)
                        self.recent.append(self.stage)
                        continue
                elif self.profile.get("version") == 2:
                    p = scores(self.model, self.profile["report"]["kind"], [features(window)])[0]
                else:
                    p = self.model.predict_proba([features(window)])[0, 1]
                if not moving and np.isfinite(p) and 0 <= p <= 1:
                    self.control_scores.append((self.next_score - STEP, float(p)))
                self.prob = self.decision.add(p)
                self.stage = self.decision.feedback()["stage"]
                self.reason = {
                    "decided": "",
                    "warming": "Collecting consecutive clean scores",
                    "weak": "The scores are too close to call",
                    "changing": "Recent scores point in different directions",
                    "waiting": "Waiting for valid scores",
                }[self.stage]
            self.recent.append(self.stage)

    def clear_window(self):
        self.raw = np.empty((0, 4))
        self.filtered = np.empty((0, 4))
        self.filter = Filter()
        self.analysis = None
        self.clear_prediction()

    def switchable(self):
        if (
            self.busy
            or self.trial is not None
            or self.store.active
            or self.guide.active
            or self.guide.audio
        ):
            raise ValueError("Finish the active operation before switching sources.")

    def receive(self, x, gap=0):
        if self.source == "Muse 2":
            self.push(x, gap)

    def push(self, x, gap=0):
        if gap:
            self.guide.pause("Packet gap. Check the headset and resume this round.")
            self.gaps += gap * 12
            self.clear_window()
            if self.trial is not None:
                self.trial = None
                self.warning = "Packets were lost. Move closer and retry this trial."
        y = self.filter.apply(x)
        self.raw = np.vstack((self.raw, x))[-FS * 4 :]
        self.filtered = np.vstack((self.filtered, y))[-FS * 4 :]
        self.total += len(x)
        self.guide.push(x, y)
        if self.store.active:
            try:
                self.store.add(x, gap)
            except Exception:
                logging.exception("Recording failed")
                self.store.active = None
                self.warning = "Could not save data. Check free space and restart before recording."
        if self.trial is not None:
            self.trial.append((x, y))
            if self.elapsed >= TRIAL:
                self.complete_trial()
        if self.total - self.processed >= FS // 4 and len(self.raw) >= 2 * FS:
            self.processed = self.total
            window = self.filtered[-2 * FS :]
            self.analysis = metrics(window, self.raw[-2 * FS :])
            self.store.summarize(self.analysis["bands"])
            self.artifact = screen(self.raw[-2 * FS :], window)
        if self.total >= self.next_score:
            self.predict()
        # An intermediate quality check can veto a decision before the next prediction.
        if (
            self.processed == self.total
            and self.artifact
            and not (
                self.profile.get("version") == 3
                and self.artifact == movement.MOTION
                and not any(p >= 0.5 for p in self.decision.history)
            )
            and self.model is not None
            and not self.guide.active
            and self.trial is None
        ):
            self.inhibit("signal", self.artifact)

    @property
    def elapsed(self):
        return sum(len(x) for x, _ in self.trial) if self.trial is not None else 0

    def begin(self):
        if (
            self.guide.active
            or self.busy
            or self.trial is not None
            or self.source == "Disconnected"
        ):
            raise ValueError("Wait for an active stream.")
        if len(self.profile["blocks"]) >= 4:
            raise ValueError("Start a new calibration first.")
        self.warning = ""
        self.clear_prediction()
        self.trial = []

    def complete_trial(self):
        raw, data = [np.vstack(a)[FS * 2 : TRIAL] for a in zip(*self.trial)]
        self.trial = None
        self.clear_prediction()
        if any(q != "stable" for block in np.split(raw, 5) for q in quality(block)):
            self.warning = "Flat or noisy signal. Adjust the sensors and repeat this trial."
            return
        block = [features(win).tolist() for win in np.split(data, 5)]
        self.profile["blocks"].append(block)
        self.profile["updated"] = now()
        self.store.save(self.source, self.profile)

    def train(self, kind):
        if self.source == "Disconnected" or self.busy:
            raise ValueError("Select an active signal first.")
        if self.guide.active or self.trial is not None:
            raise ValueError("Finish the calibration first.")
        self.clear_prediction()
        self.model, report = fit(self.profile["blocks"], kind)
        self.profile["report"] = report
        self.store.save(self.source, self.profile)

    def generate(self, count):
        state = LABELS[len(self.profile["blocks"])] if self.trial is not None else self.mode
        if self.guide.active and self.guide.target is not None:
            state = ("open", "closed")[self.guide.target]
        while count > 0:
            step = min(count, 64)
            self.push(self.sim.next(step, state))
            count -= step

    def state(self):
        return dict(
            source=self.source,
            name=self.name,
            serial=self.serial,
            busy=self.busy,
            warning=self.warning,
            n=self.total,
            analyzed=self.processed,
            gaps=self.gaps,
            mode=self.mode,
            metrics=self.analysis,
            prob=self.prob,
            feedback={
                **self.decision.feedback(),
                "stage": self.stage,
                "controlScores": list(self.control_scores),
                "recent": dict(Counter(self.recent)),
            },
            rec=self.store.active,
            recorded=self.store.n if self.store.active else 0,
            guide=self.guide.state(),
            reason=self.reason,
            artifact=self.artifact,
            trial=self.trial is not None or self.guide.active,
            elapsed=self.elapsed / FS,
            blocks=len(self.profile["blocks"]),
            updated=self.profile.get("updated"),
            report=self.profile["report"],
        )

    async def run(self):
        last = time.monotonic()
        while True:
            await asyncio.sleep(0.025)
            t = time.monotonic()
            try:
                if self.source == "Simulation":
                    batches = int(min(t - last, 1) * FS / 16)
                    if batches:
                        self.generate(batches * 16)
                        last = max(last + batches * 16 / FS, t - 1)
                else:
                    last = t
                if self.source == "Muse 2" and t - self.muse.last > 3 and not self.busy:
                    self.store.stop("interrupted")
                    self.reset("Disconnected")
                    self.warning = (
                        "Headset data stopped. Any recording has been closed. Reconnect your Muse."
                    )
                    self.busy = "Disconnecting"
                    await self.muse.close()
                    self.busy = ""
            except Exception:
                logging.exception("Processing error")
                self.warning = "Signal processing stopped. Restart CORTEX X."
                self.reset("Disconnected")
                await asyncio.sleep(0.5)
