#!/usr/bin/env python3
"""Render the T082 pt-BR script into aligned 16-bit WAV files using installed Apple voices."""

import argparse
import hashlib
import json
import os
import platform
import re
import struct
import subprocess
import tempfile
import wave
from pathlib import Path


RECIPE = Path(__file__).resolve().parents[1] / "tests/fixtures/stt-evaluation/multivoice-pt-BR.json"
SAMPLE_RATE = 16000
FRAMES_PER_MS = SAMPLE_RATE // 1000
SPEECH_PEAK = 10500
WORDS_PER_MINUTE = 165


def synthesize(voice, text, path):
    path.unlink(missing_ok=True)
    subprocess.run(
        ["/usr/bin/say", "-v", voice, "-r", str(WORDS_PER_MINUTE), "-o", str(path),
         "--file-format=WAVE", "--data-format=LEI16@16000", text],
        check=True,
    )
    with wave.open(str(path), "rb") as audio:
        if (audio.getnchannels(), audio.getsampwidth(), audio.getframerate()) != (1, 2, SAMPLE_RATE):
            raise ValueError(f"Unexpected WAV format for voice {voice}")
        frames = audio.getnframes()
        raw = audio.readframes(frames)
    if not frames or len(raw) != frames * 2:
        raise ValueError(f"Voice {voice} produced empty or incomplete PCM")
    samples = struct.unpack(f"<{frames}h", raw)
    peak = max(map(abs, samples))
    if peak == 0:
        raise ValueError(f"Voice {voice} produced only silence")
    # Keep ten milliseconds around the first/last samples above 1/256 of the peak.
    threshold = peak // 256
    start = next(i for i, x in enumerate(samples) if abs(x) > threshold)
    end = next(i for i in range(frames - 1, -1, -1) if abs(samples[i]) > threshold) + 1
    start = max(0, start - 10 * FRAMES_PER_MS)
    end = min(frames, end + 10 * FRAMES_PER_MS)
    pcm = [round(x * SPEECH_PEAK / peak) for x in samples[start:end]]
    pcm.extend([0] * (-len(pcm) % FRAMES_PER_MS))
    return pcm


def render_case(case, speakers, voice_pcm):
    turns = []
    placements = []
    end_by_source = {"mic": 0, "system": 0}
    previous_end = 0
    for line in case["turns"]:
        speaker = speakers[line["speaker"]]
        source = speaker["source"]
        start = previous_end + line["gapMs"]
        if start < end_by_source[source] or (turns and start < turns[-1]["startMs"]):
            raise ValueError(f"Invalid turn order or overlapping source in {case['id']}")
        samples = voice_pcm(speaker["voice"], line["text"])
        if not samples or len(samples) % FRAMES_PER_MS:
            raise ValueError("A synthesized turn must span whole milliseconds")
        previous_end = start + len(samples) // FRAMES_PER_MS
        end_by_source[source] = previous_end
        placements.append((source, start * FRAMES_PER_MS, samples))
        turns.append({
            "speaker": line["speaker"], "source": source, "startMs": start,
            "endMs": previous_end, "text": line["text"], "criticalTerms": line["criticalTerms"],
        })

    duration = max(end_by_source.values()) + 300 if turns else case["durationMs"]
    tracks = {source: [0] * (duration * FRAMES_PER_MS) for source in end_by_source}
    for source, offset, samples in placements:
        tracks[source][offset:offset + len(samples)] = samples
    noise = case.get("noise")
    if noise:
        state, peak = noise["seed"], noise["peak"]
        track = tracks[noise["source"]]
        for i in range(len(track)):
            state = (1664525 * state + 1013904223) & 0xFFFFFFFF
            track[i] += ((state >> 16) * (2 * peak + 1) >> 16) - peak
    tracks["mix"] = [m + s for m, s in zip(tracks["mic"], tracks["system"])]
    if any(min(track) < -32768 or max(track) > 32767 for track in tracks.values()):
        raise ValueError(f"PCM out of range in {case['id']}")
    return turns, tracks, duration


def write_track(path, samples):
    with wave.open(str(path), "wb") as output:
        output.setparams((1, 2, SAMPLE_RATE, 0, "NONE", "not compressed"))
        output.writeframes(struct.pack(f"<{len(samples)}h", *samples))
    return {"file": path.name, "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}


def generate(output):
    output.mkdir(parents=True, exist_ok=True)
    if any(output.iterdir()):
        raise ValueError("Choose a new or empty output directory")
    recipe = json.loads(RECIPE.read_text(encoding="utf-8"))
    listing = subprocess.check_output(["/usr/bin/say", "-v", "?"], text=True)
    pt_voices = set(re.findall(r"^(.+?)\s+pt_BR\s+#", listing, flags=re.MULTILINE))
    missing = {speaker["voice"] for speaker in recipe["speakers"].values()} - pt_voices
    if missing:
        raise ValueError(f"Required local pt_BR voices missing: {', '.join(sorted(missing))}")
    recipe_bytes = json.dumps(recipe, ensure_ascii=False, sort_keys=True).encode("utf-8")
    manifest = {
        "version": recipe["version"], "locale": recipe["locale"],
        "recipeSha256": hashlib.sha256(recipe_bytes).hexdigest(), "speakers": recipe["speakers"],
        "synthesis": {
            "tool": "/usr/bin/say", "macOS": platform.mac_ver()[0],
            "build": subprocess.check_output(["/usr/bin/sw_vers", "-buildVersion"], text=True).strip(),
            "wordsPerMinute": WORDS_PER_MINUTE, "sampleRate": SAMPLE_RATE, "speechPeak": SPEECH_PEAK,
        },
        "cases": [],
    }
    with tempfile.TemporaryDirectory(dir=output) as directory:
        stage = Path(directory)
        synth_path = stage / "utterance.wav"
        for case in recipe["cases"]:
            turns, tracks, duration = render_case(
                case, recipe["speakers"], lambda voice, text: synthesize(voice, text, synth_path)
            )
            files = {
                source: write_track(stage / f"{case['id']}-{source}.wav", samples)
                for source, samples in tracks.items()
            }
            item = {k: case[k] for k in ("id", "split", "condition")}
            if "noise" in case:
                item["noise"] = case["noise"]
            manifest["cases"].append({**item, "durationMs": duration, "turns": turns, "tracks": files})
        synth_path.unlink()
        manifest_file = stage / "manifest.json"
        manifest_file.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        # Link only completed files; link() refuses to replace an existing destination.
        published = []
        try:
            for path in [*sorted(stage.glob("*.wav")), manifest_file]:
                target = output / path.name
                os.link(path, target)
                published.append(target)
        except OSError:
            for target in published:
                target.unlink()
            raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="New or empty directory for synthetic audio")
    args = parser.parse_args()
    try:
        generate(args.output)
    except (OSError, ValueError, wave.Error, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Corpus generation failed: {error}\n")
