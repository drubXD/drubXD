"""Regression checks for the offline report. Only synthetic data."""

import json
import sqlite3

import numpy as np
import pytest

from ml.guided import learn, possible_eye_motion, scores
from ml.movement import CONDITIONS, vector
from research.ear_alpha import audit, motion_mask, read_session, recent_test


def test_motion_crosscheck():
    rng = np.random.default_rng(63)
    samples = []
    for weights in ([0, 0, 0, 0], [0, 1, -1, 0], [0, 1, 1, 0], [-1, 0, 0, -1]):
        signal = rng.normal(size=(512, 4))
        signal[100:160] += np.array(weights) * 95
        samples.append(signal)
    np.testing.assert_array_equal(
        motion_mask(np.array([vector(x) for x in samples])),
        [possible_eye_motion(x) for x in samples],
    )


def test_replay_separates_sources(tmp_path):
    rng = np.random.default_rng(103)
    old = rng.normal(size=(16, 6, 20))
    labels = [0, 1, 0, 1] * 4
    old[:, :, 8] += np.asarray(labels)[:, None] * 2
    data = dict(
        baseline=dict(blocks=old.tolist(), labels=labels),
        blocks=[dict(cue=k, rows=rng.normal(size=(4, 26)).tolist()) for k in CONDITIONS * 4],
    )
    file = tmp_path / "mock.sqlite"
    with sqlite3.connect(file) as db:
        db.execute("create table profiles (source TEXT,data TEXT)")
        db.execute("insert into profiles values (?,?)", ("Movement/Muse 2", json.dumps(data)))
    db.close()
    original = file.read_bytes()
    results = audit(read_session(file))
    assert file.read_bytes() == original
    json.dumps(results, allow_nan=False)
    x = np.vstack([b["rows"] for b in data["blocks"]])[:, :20]
    for name, k in (("power", "regularized"), ("ear", "alpha")):
        model = learn(np.vstack(old), np.repeat(labels, 6), k)
        np.testing.assert_allclose(results[name], scores(model, k, x))
    assert len(results["rounds"]) == 64
    blinded = data["blocks"]
    blinded[0]["cue"], blinded[1]["cue"] = blinded[1]["cue"], blinded[0]["cue"]
    other = audit(data)
    for key in ("ear", "power", "original_cv"):
        np.testing.assert_allclose(results[key], other[key])
    data["blocks"].pop()
    with pytest.raises(ValueError):
        audit(data)


def test_test_calls_and_withheld_are_separate():
    pairs = [[1, None], [0, 0], [None, None], [1, 1], [0, None]]
    result = recent_test(
        [dict(cue=cue, calls=dict(regularized=pairs, movement=pairs)) for cue in CONDITIONS]
    )
    assert result["regularized"] == dict(raw=[2, 4], calls=[1, 1, 3])
