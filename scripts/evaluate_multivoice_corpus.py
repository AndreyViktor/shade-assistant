"""Score the generated pt-BR microphone/system WAVs with the project's Swift evaluator."""

import argparse
import hashlib
import json
import re
import subprocess
import sys
import tempfile
import unicodedata
import wave
from collections import Counter
from pathlib import Path


DEFAULT_EVALUATOR = (
    Path(__file__).resolve().parents[1]
    / "native/macos/.build/release/MeetingCopilotSTTEvaluator"
)
SOURCES = ("mic", "system")
WORD_COUNTS = (
    "referenceWords", "hypothesisWords", "substitutions", "deletions", "insertions", "errors",
)


def nonnegative_integer(value):
    return type(value) is int and value >= 0


def verify_tracks(directory, tracks):
    paths = {}
    lengths = set()
    for name in (*SOURCES, "mix"):
        track = tracks[name]
        path = (directory / track["file"]).resolve()
        if not path.is_relative_to(directory) or path.suffix.lower() != ".wav":
            raise ValueError(f"expected local WAV for {name}")
        if hashlib.sha256(path.read_bytes()).hexdigest() != track["sha256"]:
            raise ValueError(f"SHA-256 mismatch for {track['file']}")
        with wave.open(str(path), "rb") as audio:
            if (audio.getnchannels(), audio.getsampwidth(), audio.getframerate()) != (1, 2, 16000):
                raise ValueError(f"expected mono 16-bit PCM at 16 kHz for {name}")
            lengths.add(audio.getnframes())
        paths[name] = path
    if len(lengths) != 1 or 0 in lengths:
        raise ValueError("the three tracks must share a nonempty timeline")
    return paths, lengths.pop()


def source_references(turns, frame_count):
    if not isinstance(turns, list):
        raise ValueError("expected a list of turns")
    by_source = {source: [] for source in SOURCES}
    for turn in turns:
        start, end = turn["startMs"], turn["endMs"]
        if not (nonnegative_integer(start) and nonnegative_integer(end) and start < end):
            raise ValueError("invalid turn interval")
        if end * 16 > frame_count + 15:
            raise ValueError("turn extends past the audio")
        if not all(isinstance(turn[key], str) and turn[key].strip() for key in ("text", "speaker")):
            raise ValueError("expected a speaker and text for each turn")
        if not isinstance(turn["criticalTerms"], list):
            raise ValueError("expected a list of critical terms")
        by_source[turn["source"]].append(turn)

    references = {}
    for source, channel in by_source.items():
        channel.sort(key=lambda turn: turn["startMs"])
        terms = {}
        previous_end = 0
        for turn in channel:
            if turn["startMs"] < previous_end:
                raise ValueError(f"ambiguous ordering of overlapping turns on {source}")
            previous_end = turn["endMs"]
            for term in turn["criticalTerms"]:
                normalized = tuple(re.findall(r"[^\W_]+", unicodedata.normalize("NFC", term).lower()))
                if not normalized:
                    raise ValueError("empty critical term")
                terms.setdefault(normalized, term)
        references[source] = (" ".join(turn["text"] for turn in channel), list(terms.values()))
    return references


def evaluate_source(evaluator, media, reference_path, reference, terms):
    reference_path.write_text(reference, encoding="utf-8")
    args = [
        str(evaluator), "--evaluate", "--media", str(media), "--reference", str(reference_path),
        "--locale", "pt-BR", "--preset", "production",
    ]
    for term in terms:
        args.extend(["--critical-term", term])
    report = json.loads(subprocess.run(args, stdout=subprocess.PIPE, check=True).stdout)
    if (report["mediaName"], report["locale"], report["preset"]) != (media.name, "pt-BR", "production"):
        raise ValueError("unexpected evaluator media, locale or preset")

    counts = {key: report["metric"][key] for key in WORD_COUNTS}
    if not all(nonnegative_integer(n) for n in counts.values()):
        raise ValueError("invalid word counts")
    words, hypothesis, substitutions, deletions, insertions, errors = (counts[key] for key in WORD_COUNTS)
    if (
        errors != substitutions + deletions + insertions
        or hypothesis != words - deletions + insertions
        or substitutions + deletions > words
        or bool(reference) != bool(words)
    ):
        raise ValueError("inconsistent word counts")
    critical = report["criticalTerms"] if terms else {"expected": 0, "missed": 0, "extra": 0}
    expected, missed, extra = (critical[key] for key in ("expected", "missed", "extra"))
    if not all(nonnegative_integer(v) for v in (expected, missed, extra)) or missed > expected:
        raise ValueError("invalid critical term counts")
    if expected < len(terms):
        raise ValueError("missing expected critical terms")
    return dict(
        counts, criticalExpected=expected, criticalMissed=missed, criticalExtra=extra,
        tracks=1, silentTracks=int(words == 0),
        silentTracksWithInsertions=int(words == 0 and insertions > 0),
    )


def with_rate(counts):
    words = counts["referenceWords"]
    return dict(counts, wordErrorRate=counts["errors"] / words if words else None)


def evaluate(directory, evaluator):
    directory = directory.resolve()
    manifest = (directory / "manifest.json").read_bytes()
    cases = json.loads(manifest)["cases"]
    if not isinstance(cases, list) or not cases:
        raise ValueError("empty case list")
    details = []
    groups = {}
    splits = {}
    total = Counter()
    seen = set()
    with tempfile.TemporaryDirectory() as temp:
        reference_path = Path(temp) / "reference.txt"
        for case in cases:
            case_id, split, condition = (case[key] for key in ("id", "split", "condition"))
            if not all(isinstance(s, str) and s.strip() for s in (case_id, split, condition)):
                raise ValueError("missing case id, split or condition")
            if case_id in seen or split not in ("ajuste", "validacao"):
                raise ValueError(f"duplicate case or unknown split for {case_id}")
            seen.add(case_id)
            paths, frame_count = verify_tracks(directory, case["tracks"])
            references = source_references(case["turns"], frame_count)
            sources = {}
            combined = Counter(cases=1)
            for source in SOURCES:
                reference, terms = references[source]
                counts = evaluate_source(evaluator, paths[source], reference_path, reference, terms)
                sources[source] = with_rate(counts)
                combined.update(counts)
            details.append(dict(
                id=case_id, split=split, condition=condition, sources=sources,
                audioSha256={name: case["tracks"][name]["sha256"] for name in paths},
            ))
            groups.setdefault((split, condition), Counter()).update(combined)
            splits.setdefault(split, Counter()).update(combined)
            total.update(combined)
    return {
        "manifestSha256": hashlib.sha256(manifest).hexdigest(), "locale": "pt-BR",
        "preset": "production", "cases": details,
        "byCondition": [
            dict(with_rate(counts), split=split, condition=condition)
            for (split, condition), counts in sorted(groups.items())
        ],
        "bySplit": [dict(with_rate(counts), split=split) for split, counts in sorted(splits.items())],
        "total": with_rate(total),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="generated corpus directory with manifest.json")
    parser.add_argument("--evaluator", type=Path, default=DEFAULT_EVALUATOR)
    args = parser.parse_args()
    try:
        report = evaluate(args.directory, args.evaluator.resolve())
    except (OSError, ValueError, KeyError, TypeError, EOFError, wave.Error, subprocess.CalledProcessError) as error:
        sys.exit(f"Corpus evaluation failed: {error}")
    print(json.dumps(report, indent=2, ensure_ascii=False, sort_keys=True))


if __name__ == "__main__":
    main()
