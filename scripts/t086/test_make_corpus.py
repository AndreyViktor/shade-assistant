import hashlib
import json
import struct
import tempfile
import unittest
import wave
from pathlib import Path

from make_corpus import make


class CorpusTest(unittest.TestCase):
    def test_mixes_two_voices_and_rejects_changed_source(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            source = root / 'source'
            source.mkdir()
            cases = []
            voices = {'a01': ['caio', 'bia'], 'a03': ['bia'], 'a06': ['caio'],
                      'v01': ['bia', 'caio'], 'v02': ['caio'], 'v05': ['bia']}
            for name, speakers in voices.items():
                path = source / (name + '.wav')
                with wave.open(str(path), 'wb') as out:
                    out.setparams((1, 2, 16000, 0, 'NONE', 'not compressed'))
                    out.writeframes(struct.pack('<32000h', *([1000] * 32000)))
                turns = [dict(speaker=v, startMs=i * 800, endMs=(i + 1) * 800) for i, v in enumerate(speakers)]
                cases.append(dict(id=name, turns=turns, tracks={'system': {
                    'file': path.name, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest()}}))
            (source / 'manifest.json').write_text(json.dumps({'cases': cases}))
            output = root / 'out'
            make(source, output)
            for split in ('ajuste', 'validacao'):
                result = json.loads((output / (split + '.json')).read_text())
                self.assertEqual(24, len(result['turns']))
                turns = result['turns']
                self.assertEqual(500, turns[2]['endMs'] - turns[3]['startMs'])
                with wave.open(str(output / (split + '.wav')), 'rb') as audio:
                    audio.setpos((turns[3]['startMs'] + 100) * 16)
                    sample = struct.unpack('<h', audio.readframes(1))[0]
                    self.assertEqual(2000, sample)
            (source / 'a01.wav').write_bytes(b'changed')
            with self.assertRaisesRegex(ValueError, 'hash mismatch'):
                make(source, root / 'second')


if __name__ == '__main__':
    unittest.main()
