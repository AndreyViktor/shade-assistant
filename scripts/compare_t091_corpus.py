#!/usr/bin/env python3
"""Compare the T091 gate on the same verified synthetic files; output omits text."""

import argparse
import csv
import json
import subprocess
import tempfile
from pathlib import Path

from evaluate_multivoice_corpus import DEFAULT_EVALUATOR, source_references, verify_tracks

ROOT = Path(__file__).resolve().parents[1]


def compare(directory, evaluator):
    directory = directory.resolve()
    manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    with (ROOT / "docs/evidence/tasks/T082-trilhas.csv").open(encoding="utf-8") as file:
        expected = {row["file"]: row["sha256"] for row in csv.DictReader(file)}
    actual = {track["file"]: track["sha256"] for case in manifest["cases"]
              for track in case["tracks"].values()}
    if actual != expected:
        raise ValueError("manifest does not match the T082 WAV hashes")
    results = []
    with tempfile.TemporaryDirectory() as temp:
        reference_path = Path(temp) / "reference.txt"
        for case in manifest["cases"]:
            paths, frames = verify_tracks(directory, case["tracks"])
            references = source_references(case["turns"], frames)
            for source in ("mic", "system"):
                reference, terms = references[source]
                reference_path.write_text(reference, encoding="utf-8")
                args = [str(evaluator), "--evaluate", "--media", str(paths[source]),
                        "--reference", str(reference_path), "--locale", "pt-BR",
                        "--preset", "production", "--show-text"]
                for term in terms:
                    args.extend(["--critical-term", term])
                reports = []
                for suffix in ([], ["--suppress-initial-silence"]):
                    reports.append(json.loads(subprocess.run(
                        args + suffix, stdout=subprocess.PIPE, check=True).stdout))
                same = reports[0].get("hypothesis") == reports[1].get("hypothesis")
                for report in reports:
                    report.pop("reference", None)
                    report.pop("hypothesis", None)
                results.append(dict(case=case["id"], split=case["split"], source=source,
                                    sameHypothesis=same, baseline=reports[0], filtered=reports[1]))
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--evaluator", type=Path, default=DEFAULT_EVALUATOR)
    args = parser.parse_args()
    print(json.dumps(compare(args.directory, args.evaluator.resolve()), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
