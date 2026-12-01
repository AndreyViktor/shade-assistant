#!/usr/bin/env python3
"""Render T089 synthetic interview utterances to local WAV files for T090."""

import argparse
import hashlib
import json
import platform
import re
import subprocess
import wave
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
RECIPE = ROOT / "tests/fixtures/suggestion-evaluation/it-interview-v1.json"
VOICES = {
    "Alice": "Luciana", "Bob": "Flo (Português (Brasil))", "Candidata": "Luciana"
}
SAMPLE_RATE = 16000
WPM = 165


def render(output: Path) -> None:
    output.mkdir(parents=True, exist_ok=True)
    if any(output.iterdir()):
        raise ValueError("Choose a new or empty output directory")
    listing = subprocess.check_output(["/usr/bin/say", "-v", "?"], text=True)
    installed = re.findall(r"^(.+?)\s+pt_BR\s+#", listing, re.MULTILINE)
    if "Luciana" not in installed or not any(v.startswith("Flo (") for v in installed):
        raise ValueError("Required local pt_BR voices are missing")

    recipe = json.loads(RECIPE.read_text(encoding="utf-8"))
    turns = []
    previous_end = 0
    for index, line in enumerate(recipe["turns"]):
        path = output / f"utterance-{index:02d}.wav"
        subprocess.run(
            ["/usr/bin/say", "-v", VOICES[line["speaker"]], "-r", str(WPM),
             "-o", str(path), "--file-format=WAVE", "--data-format=LEI16@16000", line["text"]],
            check=True,
        )
        with wave.open(str(path), "rb") as audio:
            if (audio.getnchannels(), audio.getsampwidth(), audio.getframerate()) != (1, 2, SAMPLE_RATE):
                raise ValueError("Unexpected synthesized WAV format")
            duration_ms = round(audio.getnframes() * 1000 / SAMPLE_RATE)
        if duration_ms <= 0:
            raise ValueError("Synthesized utterance is empty")
        start_ms = max(line["atMs"], previous_end + 300)
        end_ms = start_ms + duration_ms
        previous_end = end_ms
        turns.append({
            "id": line["id"], "speaker": line["speaker"], "source": line["source"],
            "file": path.name, "startMs": start_ms, "endMs": end_ms,
            "text": line["text"], "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        })
    manifest = {
        "schemaVersion": 1, "corpusId": recipe["id"], "synthetic": True,
        "locale": recipe["locale"], "tool": "/usr/bin/say", "macOS": platform.mac_ver()[0],
        "sampleRate": SAMPLE_RATE, "wordsPerMinute": WPM, "turns": turns,
    }
    (output / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    try:
        render(parser.parse_args().output)
    except (OSError, ValueError, wave.Error, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Audio generation failed: {error}\n")
