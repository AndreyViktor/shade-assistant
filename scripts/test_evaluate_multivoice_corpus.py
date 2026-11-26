import hashlib
import json
import subprocess
import tempfile
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

from evaluate_multivoice_corpus import evaluate, source_references


def turn(source, start, text, terms=()):
    return dict(
        source=source, speaker="local" if source == "mic" else "remota", startMs=start,
        endMs=start + 100, text=text, criticalTerms=list(terms),
    )


class CorpusEvaluationTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.directory = Path(temp.name)
        self.cases = []

    def add_case(self, case_id, split, condition, turns):
        tracks = {}
        for suffix in ("mic", "system", "mix"):
            name = f"{case_id}-{suffix}.wav"
            path = self.directory / name
            with wave.open(str(path), "wb") as audio:
                audio.setparams((1, 2, 16000, 0, "NONE", "not compressed"))
                audio.writeframes(b"\x00\x00" * 16000)
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
            tracks[suffix] = {"file": name, "sha256": digest}
        self.cases.append(dict(id=case_id, split=split, condition=condition, turns=turns, tracks=tracks))
        (self.directory / "manifest.json").write_text(json.dumps({"cases": self.cases}))

    def test_real_cli_arguments_and_aggregation_from_control_reports(self):
        self.add_case("a", "ajuste", "sobreposicao", [
            turn("mic", 110, "não.", ["não"]), turn("system", 40, "Volta."),
            turn("mic", 0, "Não", ["Não"]),
        ])
        self.add_case("b", "ajuste", "silencio", [])
        self.add_case("c", "validacao", "curta", [turn("system", 0, "Três.", ["três"])])
        # n, h, substitutions, deletions, insertions and selected critical-term counts.
        outputs = {
            "a-mic.wav": ("Não não.", ["Não"], (2, 1, 0, 1, 0), (2, 1, 0)),
            "a-system.wav": ("Volta.", [], (1, 1, 0, 0, 0), None),
            "b-mic.wav": ("", [], (0, 0, 0, 0, 0), None),
            "b-system.wav": ("", [], (0, 1, 0, 0, 1), None),
            "c-mic.wav": ("", [], (0, 0, 0, 0, 0), None),
            "c-system.wav": ("Três.", ["três"], (1, 0, 0, 1, 0), (1, 1, 0)),
        }

        def fake_evaluator(args, **kwargs):
            name = Path(args[args.index("--media") + 1]).name
            expected_reference, terms, words, critical = outputs.pop(name)
            reference_file = Path(args[args.index("--reference") + 1])
            self.assertEqual(reference_file.read_text(), expected_reference)
            self.assertEqual(args[args.index("--preset") + 1], "production")
            self.assertEqual(args[args.index("--locale") + 1], "pt-BR")
            self.assertEqual([args[i + 1] for i, a in enumerate(args) if a == "--critical-term"], terms)
            self.assertNotIn("--show-text", args)
            n, h, s, d, i = words
            result = dict(
                mediaName=name, preset="production", locale="pt-BR", processingMs=123,
                metric=dict(referenceWords=n, hypothesisWords=h, substitutions=s,
                            deletions=d, insertions=i, errors=s + d + i),
            )
            if critical:
                expected, missed, extra = critical
                result["criticalTerms"] = dict(expected=expected, missed=missed, extra=extra)
            return subprocess.CompletedProcess(args, 0, json.dumps(result).encode())

        with patch("subprocess.run", side_effect=fake_evaluator):
            report = evaluate(self.directory, Path("fixture-evaluator"))
        self.assertFalse(outputs)
        self.assertEqual(report["total"]["cases"], 3)
        self.assertEqual(report["total"]["referenceWords"], 4)
        self.assertEqual(report["total"]["criticalExpected"], 3)
        self.assertEqual(report["total"]["criticalMissed"], 2)
        self.assertEqual(report["total"]["wordErrorRate"], 3 / 4)
        self.assertEqual(report["total"]["tracks"], 6)
        self.assertEqual(report["total"]["silentTracks"], 3)
        self.assertEqual(report["total"]["silentTracksWithInsertions"], 1)
        silence = next(row for row in report["byCondition"] if row["condition"] == "silencio")
        self.assertIsNone(silence["wordErrorRate"])
        self.assertEqual(silence["insertions"], 1)
        self.assertEqual(report["bySplit"][0]["wordErrorRate"], 2 / 3)
        self.assertEqual(report["cases"][0]["sources"]["mic"]["deletions"], 1)
        self.assertNotIn("processingMs", json.dumps(report))

    def test_hash_checked_even_for_mix_before_scoring(self):
        self.add_case("a", "ajuste", "silencio", [])
        (self.directory / "a-mix.wav").write_bytes(b"changed")
        with patch("subprocess.run") as run, self.assertRaisesRegex(ValueError, "SHA-256"):
            evaluate(self.directory, Path("fixture-evaluator"))
        run.assert_not_called()

    def test_rejects_ambiguous_source_order_and_out_of_bounds_turn(self):
        with self.assertRaisesRegex(ValueError, "overlapping"):
            source_references([turn("system", 0, "A."), turn("system", 90, "B.")], 16000)
        with self.assertRaisesRegex(ValueError, "extends past"):
            source_references([turn("mic", 950, "Oi.")], 16000)

    def test_incomplete_swift_output_stops_evaluation(self):
        self.add_case("a", "ajuste", "silencio", [])
        reply = b'{"mediaName":"a-mic.wav","locale":"pt-BR","preset":"production","metric":{}}'
        with patch("subprocess.run", return_value=subprocess.CompletedProcess([], 0, reply)):
            with self.assertRaises(KeyError):
                evaluate(self.directory, Path("fixture-evaluator"))


if __name__ == "__main__":
    unittest.main()
