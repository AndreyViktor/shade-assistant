#!/usr/bin/env python3
"""Score T086's two-speaker synthetic replays, including overlap."""
import argparse
import itertools
import json
import math
from collections import Counter
from pathlib import Path

VOICES = ("caio", "bia")


def score(reference, model, baseline):
    duration = reference["durationMs"]
    turns = reference["turns"]
    frames = model["frames"]
    indexed = {frame["frame"]: frame for frame in frames}
    if not frames or len(indexed) != len(frames) or set(indexed) != set(range(math.ceil(duration / 80))):
        raise ValueError("Missing or duplicate finalized frames")
    if any(len(f["probabilities"]) != 4 for f in frames):
        raise ValueError("Expected four speaker probabilities per frame")

    def ref(t):
        return {v for v in VOICES if any(x["speaker"] == v and x["startMs"] <= t < x["endMs"] for x in turns)}

    def pred(t):
        return {i for i, p in enumerate(indexed[t // 80]["probabilities"]) if p >= 0.5}

    times = range(0, duration, 10)
    # The last 10 ms cell may extend beyond the recording; count only real audio.
    def weight(t):
        return min(10, duration - t)

    overlap = {
        (i, voice): sum(weight(t) for t in times if i in pred(t + weight(t) // 2) and voice in ref(t + weight(t) // 2))
        for i in range(4) for voice in VOICES
    }
    best = max(itertools.permutations(range(4), 2), key=lambda m: sum(overlap[m[j], v] for j, v in enumerate(VOICES)))
    mapping = {best[j]: v for j, v in enumerate(VOICES)}

    def calculate(predict, assignment):
        counts = Counter()
        for t in times:
            middle = t + weight(t) // 2
            r, h = ref(middle), predict(middle)
            correct = len(r & {assignment[i] for i in h if i in assignment})
            nr, nh = len(r), len(h)
            missed, false = max(0, nr - nh), max(0, nh - nr)
            confusion = min(nr, nh) - correct
            w = weight(t)
            counts["referenceMs"] += nr * w
            counts["missMs"] += missed * w
            counts["falseMs"] += false * w
            counts["confusionMs"] += confusion * w
            condition = "overlap" if nr >= 2 else "singleOrSilence"
            counts[condition + "ReferenceMs"] += nr * w
            counts[condition + "ErrorMs"] += (missed + false + confusion) * w
        return dict(counts)

    dominant = max(VOICES, key=lambda v: sum(weight(t) for t in times if v in ref(t + weight(t) // 2)))
    control = calculate(lambda t: {0} if ref(t) else set(), {0: dominant})
    labels = {}
    for voice in VOICES:
        labels[voice] = []
        for turn in (x for x in turns if x["speaker"] == voice):
            counts = Counter(i for t in range(turn["startMs"], turn["endMs"], 10) for i in pred(t + 5))
            labels[voice].append(counts.most_common(1)[0][0] if counts else None)
    pairs = [(a, b) for labels_for_voice in labels.values() for a, b in zip(labels_for_voice, labels_for_voice[1:]) if a is not None and b is not None]
    latencies = sorted(f["received"] - (f["frame"] + 0.5) * 0.08 for f in frames)
    return {
        "mapping": mapping,
        "frames": len(frames),
        "latencyP95Seconds": latencies[math.ceil(len(latencies) * 0.95) - 1],
        "model": calculate(pred, mapping),
        "baseline": control,
        "swaps": sum(a != b for a, b in pairs),
        "opportunities": len(pairs),
        "baseCpuPercent": baseline["cpuSeconds"] / baseline["wallSeconds"] * 100,
        "modelCpuPercent": model["cpuSeconds"] / model["wallSeconds"] * 100,
        "baseRssBytes": baseline["peakRssBytes"],
        "modelRssBytes": model["peakRssBytes"],
        "sttResults": [baseline["resultCount"], model["resultCount"]],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--run", choices=("t086", "repeticao"), default="t086")
    args = parser.parse_args()
    for split in ("ajuste", "validacao"):
        def read(name):
            return json.loads((args.directory / name).read_text())
        print(json.dumps({"split": split, **score(read(split + ".json"), read(args.run + "-" + split + "-model.json"), read(args.run + "-" + split + "-baseline.json"))}, indent=2))
