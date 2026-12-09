import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from evaluate import align, prepare, score, write_wav
from simulate_gate import WINDOW, read_track


class EvaluationTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name)
        self.mic = self.path / 'mic.wav'
        self.system = self.path / 'system.wav'
        write_wav(self.mic, [23] * (WINDOW * 30))
        write_wav(self.system, [400] * WINDOW + [0] * (WINDOW * 29))

    def test_align_pads_at_supplied_offsets_and_rejects_truncation(self):
        result = align(self.mic, self.system, 2, 5, WINDOW * 30 + 6, self.path / 'aligned')
        self.assertEqual(result['offsetFrames'], {'mic': 2, 'system': 5})
        self.assertEqual(read_track(self.path / 'aligned/mic.wav')[:3], (0, 0, 23))
        self.assertEqual(read_track(self.path / 'aligned/system.wav')[5], 400)
        with self.assertRaises(ValueError):
            align(self.mic, self.system, 0, 1, WINDOW * 30, self.path / 'bad')
        self.assertFalse((self.path / 'bad').exists())

    def test_gate_retains_timeline_and_does_not_overwrite(self):
        result = prepare(self.mic, self.system, self.path / 'gated')
        data = read_track(self.path / 'gated/mic-gated.wav')
        self.assertEqual(len(data), WINDOW * 30)
        self.assertEqual(result['mutedFrames'], WINDOW * 21)
        self.assertEqual(data[:WINDOW * 21], (0,) * (WINDOW * 21))
        self.assertEqual(data[-1], 23)
        with self.assertRaises(FileExistsError):
            prepare(self.mic, self.system, self.path / 'gated')

    def test_rejects_unaligned_audio_before_creating_output(self):
        write_wav(self.system, [0])
        with self.assertRaises(ValueError):
            prepare(self.mic, self.system, self.path / 'bad')
        self.assertFalse((self.path / 'bad').exists())

    def test_score_passes_each_reference_to_existing_evaluator(self):
        turns = [{'source': 'mic', 'speaker': 'Lia', 'startMs': 0, 'endMs': 10,
                  'text': 'teste local', 'criticalTerms': ['local']},
                 {'source': 'system', 'speaker': 'Caio', 'startMs': 10, 'endMs': 20,
                  'text': 'teste remoto', 'criticalTerms': []}]
        calls = []
        def fake(evaluator, media, reference_path, reference, terms):
            calls.append((media.name, reference, terms))
            return {'referenceWords': 2, 'errors': 1}
        with patch('evaluate.evaluate_source', side_effect=fake):
            report = score(self.mic, self.system, turns, Path('/unused'))
        self.assertEqual(calls, [('mic.wav', 'teste local', ['local']), ('system.wav', 'teste remoto', [])])
        self.assertEqual(report['sources']['mic']['wordErrorRate'], 0.5)
        self.assertIn('no T056', report['limitations'])
        json.dumps(report)

    def test_score_rejects_invalid_references_and_length(self):
        with self.assertRaises(ValueError):
            score(self.mic, self.system, [{'source': 'mic', 'speaker': 'x', 'startMs': 0,
                                          'endMs': 1000, 'text': 'x', 'criticalTerms': []}], Path('/unused'))
        write_wav(self.system, [0])
        with self.assertRaises(ValueError):
            score(self.mic, self.system, [], Path('/unused'))


if __name__ == '__main__':
    unittest.main()
