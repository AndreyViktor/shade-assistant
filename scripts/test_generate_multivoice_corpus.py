import hashlib
import json
import struct
import tempfile
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

import generate_multivoice_corpus as corpus


def fake_say(args, check):
    # Opposite polarities make source swaps visible in the additive-mix checks.
    voice = args[args.index("-v") + 1]
    level = -40 if voice == "Luciana" else 80
    signal = [0] * 320 + [level] * 16000 + [0] * 320
    path = Path(args[args.index("-o") + 1])
    corpus.write_track(path, signal)


def read_pcm(directory, spec, duration):
    path = directory / spec["file"]
    assert hashlib.sha256(path.read_bytes()).hexdigest() == spec["sha256"]
    with wave.open(str(path), "rb") as audio:
        frames = audio.getnframes()
        assert audio.getnchannels() == 1 and audio.getsampwidth() == 2
        assert audio.getframerate() == 16000 and frames == duration * 16
        return struct.unpack(f"<{frames}h", audio.readframes(frames))


class GeneratorTests(unittest.TestCase):
    def test_recipe_has_disjoint_texts_and_all_conditions_and_speakers_per_split(self):
        recipe = json.loads(corpus.RECIPE.read_text(encoding="utf-8"))
        expected = {"curta", "sigla", "numero-negacao", "silencio", "ruido", "sobreposicao"}
        texts = {}
        self.assertEqual(3, len(set(s["voice"] for s in recipe["speakers"].values())))
        ids = [case["id"] for case in recipe["cases"]]
        self.assertEqual(len(set(ids)), len(ids))
        for split in ("ajuste", "validacao"):
            cases = [case for case in recipe["cases"] if case["split"] == split]
            self.assertEqual({c["condition"] for c in cases}, expected)
            turns = [line for case in cases for line in case["turns"]]
            self.assertEqual({line["speaker"] for line in turns}, set(recipe["speakers"]))
            texts[split] = {line["text"].casefold() for line in turns}
            for line in turns:
                for term in line["criticalTerms"]:
                    self.assertIn(term.casefold(), line["text"].casefold().strip(".?").split())
        self.assertTrue(texts["ajuste"].isdisjoint(texts["validacao"]))

    def test_generated_tracks_manifest_and_repetition(self):
        recipe = json.loads(corpus.RECIPE.read_text(encoding="utf-8"))
        voices = "\n".join(s["voice"] + " pt_BR # test" for s in recipe["speakers"].values())
        with tempfile.TemporaryDirectory() as directory:
            first, second = Path(directory) / "first", Path(directory) / "second"
            with patch.object(corpus.subprocess, "run", fake_say), patch.object(
                corpus.subprocess, "check_output", side_effect=[voices, "test", voices, "test"]
            ), patch.object(corpus.platform, "mac_ver", return_value=("test", (), "")):
                corpus.generate(first)
                corpus.generate(second)
            self.assertEqual((first / "manifest.json").read_bytes(), (second / "manifest.json").read_bytes())
            manifest = json.loads((first / "manifest.json").read_text(encoding="utf-8"))
            for case, spec in zip(manifest["cases"], recipe["cases"]):
                with self.subTest(case=case["id"]):
                    pcm = {
                        source: read_pcm(first, file, case["durationMs"])
                        for source, file in case["tracks"].items()
                    }
                    self.assertEqual(tuple(m + s for m, s in zip(pcm["mic"], pcm["system"])), pcm["mix"])
                    self.assertLess(max(map(abs, pcm["mix"])), 32768)
                    for turn, line in zip(case["turns"], spec["turns"]):
                        speaker = recipe["speakers"][line["speaker"]]
                        self.assertEqual(turn["source"], speaker["source"])
                        self.assertEqual(turn["speaker"], line["speaker"])
                        self.assertEqual(turn["endMs"] - turn["startMs"], 1020)
                        middle = (turn["startMs"] + 500) * 16
                        sample = pcm[turn["source"]][middle]
                        if turn["source"] == "mic":
                            self.assertLess(sample, -9000)
                        else:
                            self.assertGreater(sample, 9000)
                    if case["condition"] == "silencio":
                        self.assertFalse(any(pcm["mic"]) or any(pcm["system"]))
                    if case["condition"] == "ruido":
                        source = spec["noise"]["source"]
                        self.assertTrue(any(pcm[source][:250 * 16]))
                        self.assertFalse(any(pcm["mic" if source == "system" else "system"]))
                    if case["condition"] == "sobreposicao":
                        earlier, later = case["turns"]
                        self.assertNotEqual(earlier["source"], later["source"])
                        self.assertEqual(earlier["endMs"] - later["startMs"], -spec["turns"][1]["gapMs"])

    def test_rejects_existing_output(self):
        with tempfile.TemporaryDirectory() as directory:
            existing = Path(directory) / "saved.wav"
            existing.write_bytes(b"keep")
            with self.assertRaisesRegex(ValueError, "empty output"):
                corpus.generate(Path(directory))
            self.assertEqual(existing.read_bytes(), b"keep")

    def test_rejects_successful_synthesis_with_no_frames(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "empty.wav"
            with patch.object(corpus.subprocess, "run", side_effect=lambda *a, **kw: corpus.write_track(path, [])):
                with self.assertRaisesRegex(ValueError, "empty or incomplete PCM"):
                    corpus.synthesize("Luciana", "Teste", path)


if __name__ == "__main__":
    unittest.main()
