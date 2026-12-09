#!/usr/bin/env python3
"""Assemble two-speaker system-audio sessions from the T082 synthetic corpus."""
import argparse
import hashlib
import json
import struct
import wave
from pathlib import Path

RECIPES = {
    "ajuste": {"caio": ["a01", "a06"], "bia": ["a01", "a03"]},
    "validacao": {"caio": ["v01", "v02"], "bia": ["v01", "v05"]},
}


def make(source, output):
    output.mkdir(parents=True, exist_ok=True)
    if any(output.iterdir()):
        raise ValueError("Choose an empty output directory")
    manifest = json.loads((source / "manifest.json").read_text())
    cases = {case["id"]: case for case in manifest["cases"]}
    for split, people in RECIPES.items():
        clips = {}
        for voice, ids in people.items():
            clips[voice] = []
            for name in ids:
                case = cases[name]
                turn = next(t for t in case["turns"] if t["speaker"] == voice)
                track = case["tracks"]["system"]
                path = source / track["file"]
                if hashlib.sha256(path.read_bytes()).hexdigest() != track["sha256"]:
                    raise ValueError(f"T082 hash mismatch: {name}")
                with wave.open(str(path), "rb") as audio:
                    if (audio.getframerate(), audio.getnchannels(), audio.getsampwidth()) != (16000, 1, 2):
                        raise ValueError("Expected mono PCM16 at 16 kHz")
                    audio.setpos(turn["startMs"] * 16)
                    data = audio.readframes((turn["endMs"] - turn["startMs"]) * 16)
                if len(data) != (turn["endMs"] - turn["startMs"]) * 32:
                    raise ValueError("Incomplete turn")
                clips[voice].append((name, struct.unpack(f"<{len(data) // 2}h", data)))
        samples, turns, previous = [], [], 0
        for n in range(24):
            voice = ("caio", "bia")[n % 2]
            origin, clip = clips[voice][(n // 2) % 2]
            start = previous + (250 if n == 0 or n % 4 != 3 else -500)
            end = start + len(clip) // 16
            samples.extend([0] * max(0, end * 16 - len(samples)))
            for j, value in enumerate(clip):
                samples[start * 16 + j] += value
            turns.append({"speaker": voice, "startMs": start, "endMs": end, "origin": origin})
            previous = end
        samples.extend([0] * 4800)
        if max(map(abs, samples)) >= 32768:
            raise ValueError("Overlapping PCM clips")
        with wave.open(str(output / f"{split}.wav"), "wb") as audio:
            audio.setparams((1, 2, 16000, 0, "NONE", "not compressed"))
            audio.writeframes(struct.pack(f"<{len(samples)}h", *samples))
        (output / f"{split}.json").write_text(
            json.dumps({"durationMs": len(samples) // 16, "turns": turns}, indent=2) + "\n"
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    make(args.source, args.output)
