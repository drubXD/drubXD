"""Two local classifiers. We persist numeric inputs and refit, never load pickles."""

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import balanced_accuracy_score, confusion_matrix
from sklearn.naive_bayes import GaussianNB
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

LABELS = ("open", "closed", "open", "closed")


def fit(blocks, kind):
    if len(blocks) != 4 or any(len(b) != 5 for b in blocks):
        raise ValueError("Finish all four calibration trials first.")
    x = np.vstack(blocks)
    y = np.repeat([0, 1, 0, 1], 5)
    if kind not in ("logistic", "bayes"):
        raise ValueError("Select a supported classifier.")
    model = make_pipeline(
        StandardScaler(),
        LogisticRegression(max_iter=500) if kind == "logistic" else GaussianNB(var_smoothing=0.1),
    )
    # Hold out entire later trials, then refit on all windows for live inference.
    model.fit(x[:10], y[:10])
    predicted = model.predict(x[10:])
    score = float(balanced_accuracy_score(y[10:], predicted))
    matrix = confusion_matrix(y[10:], predicted, labels=[0, 1]).tolist()
    model.fit(x, y)
    return model, dict(kind=kind, score=round(score, 4), matrix=matrix, n=20)
