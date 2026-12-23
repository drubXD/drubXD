"""Fixed, local Windows cues. Never interpolate browser input into a shell."""

import asyncio
import base64
import functools
import json
import os
import subprocess
from pathlib import Path

WORDS = {
    "movement_start": "Keep your head still. Follow each instruction until the next one. Starting in three, two, one.",
    "focus": "Eyes open. Look at the center dot.",
    "read": "Eyes open. Read silently. Repeat if you finish.",
    "glance": "Eyes open. Alternate between the dots every second.",
    "shut": "Close your eyes now. Keep them gently closed until the next cue.",
    "movement_repeat": "Open your eyes. Check sensor contact. Repeating that round.",
    "check": "Voice check. Wait for the first cue before closing your eyes.",
    "start": "Relax your jaw. Look gently at one spot when open. Follow each cue, even if it repeats. Starting in three, two, one.",
    "open": "Eyes open.",
    "closed": "Eyes closed.",
    "pause": "Paused. Open your eyes and rest.",
    "break": "Training complete. Open your eyes. Take a break before the test.",
    "done": "Test complete. Open your eyes and relax.",
    "retry": "Signal interrupted. Open your eyes. Check the screen before resuming.",
}


@functools.lru_cache(maxsize=1)
def clips():
    script = r"""
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
Add-Type -AssemblyName System.Speech
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
    $voice.SelectVoiceByHints([System.Speech.Synthesis.VoiceGender]::Female,[System.Speech.Synthesis.VoiceAge]::Adult,0,[cultureinfo]'en-US')
    foreach($text in (ConvertFrom-Json ([Console]::ReadLine()))) {
        $stream=New-Object System.IO.MemoryStream
        $voice.SetOutputToWaveStream($stream)
        $voice.Speak($text)
        $voice.SetOutputToNull()
        [Console]::WriteLine([Convert]::ToBase64String($stream.ToArray()))
        $stream.Dispose()
    }
} finally { $voice.Dispose() }
"""
    exe = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    run = subprocess.run(
        [
            str(exe),
            "-NoProfile",
            "-NonInteractive",
            "-EncodedCommand",
            base64.b64encode(script.encode("utf-16-le")).decode("ascii"),
        ],
        capture_output=True,
        check=True,
        timeout=24,
        creationflags=subprocess.CREATE_NO_WINDOW,
        input=(json.dumps(list(WORDS.values())) + "\n").encode(),
    )
    data = {
        key: base64.b64decode(line)
        for key, line in zip(WORDS, run.stdout.splitlines(), strict=True)
    }
    if any(not w.startswith(b"RIFF") or len(w) < 1000 for w in data.values()):
        raise RuntimeError("Missing voice clips")
    return data


def play(key):
    import winsound

    winsound.PlaySound(clips()[key], winsound.SND_MEMORY | winsound.SND_NODEFAULT)


async def speak(key):
    try:
        await asyncio.to_thread(play, key)
    except Exception as err:
        raise ValueError(
            "Windows voice unavailable. Check the audio output and English speech voice."
        ) from err
