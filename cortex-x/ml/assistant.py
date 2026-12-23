"""Read-only retrieval over a fixed set of lab topics. No tools or arbitrary actions."""

import re

from sklearn.feature_extraction.text import TfidfVectorizer

TOPICS = {
    "signal": "how is my signal quality stable noise noisy contact electrodes flat check fit",
    "bands": "what is my strongest dominant band power alpha beta theta delta gamma frequency spectrum peak explain",
    "model": "my model performance evaluate accuracy confidence score validate training results classifier",
    "cal": "how do i calibrate start calibration open closed eyes train first trial",
    "connect": "how do i connect muse headset bluetooth connection pairing setup discover charge",
    "record": "how do i record recording save export csv data download session history research",
    "talk": "how do i communicate type communication message binary choices yes no spell",
    "robot": "robotics robot drive simulation rover arm control help",
    "privacy": "permissions privacy where stored local files database internet send email cloud delete access",
}
V = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5))
M = V.fit_transform(list(TOPICS.values()))


def answer(query, s):
    q = query.lower()
    if re.search(
        r"\b(send|upload|email|delete|remove|erase|execute|publish|share|install|shutdown|launch)\b",
        q,
    ):
        return (
            "I only read the current lab summary and explain controls. I cannot perform that action. No changes were made.",
            "settings",
        )
    if re.search(r"what (is|does) (an )?eeg|explain eeg", q):
        return (
            "EEG records tiny voltage differences at the scalp. Live EEG displays four channels in microvolts. Movement, blinking and muscle activity can also affect the traces.",
            "live",
        )
    if re.search(r"\b(mean|define|explain|what is|what are)\b", q):
        for band, bounds in zip(
            ("delta", "theta", "alpha", "beta", "gamma"), ("1–4", "4–8", "8–13", "13–30", "30–45")
        ):
            if band in q:
                return (
                    f"{band.title()} is the {bounds} Hz range in this lab. Its percentage compares power in that range with total power from 1 to 45 Hz over the last two seconds. A single band cannot establish a mental state.",
                    "live",
                )
    scores = (M @ V.transform([query]).T).toarray().ravel()
    key = list(TOPICS)[scores.argmax()]
    m, report = s["metrics"], s["report"]
    if scores.max() < 0.13:
        return (
            "I can explain your live signal, calibration, model, recordings or controls. I can only read lab status and suggest a page.",
            "",
        )
    if key in ("signal", "bands") and not m:
        return "I need two seconds of continuous samples to summarize your signal.", "live"
    if key == "signal":
        n = m["quality"].count("stable")
        advice = (
            "Keep still and relax your jaw."
            if n == 4
            else "Move hair aside and adjust both earpieces."
        )
        return (
            f"{s['source']} · {n}/4 channels meet the amplitude check. {advice} This check cannot measure impedance.",
            "live",
        )
    if key == "bands":
        i = max(range(5), key=m["bands"].__getitem__)
        label = ["Delta", "Theta", "Alpha", "Beta", "Gamma"][i]
        return (
            f"{s['source']} · {label} has the largest share at {m['bands'][i]:.1f}% of 1–45 Hz power. The strongest single bin is {m['peak']} Hz. These measurements alone cannot identify a mental state.",
            "live",
        )
    if key == "model" and report:
        return (
            f"{s['source']} · {report['score']:.0%} balanced accuracy across {report.get('n', 10)} test windows before smoothing. This small test cannot establish accuracy in future sessions.",
            "models",
        )
    return {
        "model": (
            "No trained model for this source yet. Try guided calibration to compare three models.",
            "models",
        ),
        "cal": (
            f"{s['guide']['training']} of 16 guided training rounds saved for {s['source']}. Test the voice and follow each cue. After training, run eight separate test rounds.",
            "calibration",
        ),
        "connect": (
            "Unplug the charged band, switch it on and close other Muse apps. Enable Bluetooth in Windows, then scan in the connection guide.",
            "connect",
        ),
        "record": (
            "Use Record in Live EEG. Add markers if needed. Stop and save, then open Research to download raw microvolts as CSV.",
            "research",
        ),
        "talk": (
            "Start hands-free spelling with eyes open. Every five seconds, an open majority advances the highlight and a closed majority selects the group. Reopen after the chime. Esc pauses.",
            "communication",
        ),
        "robot": (
            "Start hands-free drive for a step every five seconds. An open majority moves forward and a closed majority turns left. Esc pauses. The arm stays manual. Both are simulations.",
            "robotics",
        ),
        "privacy": (
            "I can read the current lab summary. I cannot operate your device, send data or edit files. Recordings are stored locally in SQLite. CSV copies follow your browser download settings.",
            "settings",
        ),
    }[key]
