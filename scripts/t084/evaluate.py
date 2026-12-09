#!/usr/bin/env python3
"""Prepare an offline gate and score paired synthetic WAVs with the T082 evaluator."""
import argparse
import hashlib
import json
import struct
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from evaluate_multivoice_corpus import DEFAULT_EVALUATOR, evaluate_source, source_references, with_rate
from simulate_gate import RATE, gate, read_track


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_wav(path, samples):
    with wave.open(str(path), 'wb') as audio:
        audio.setparams((1, 2, RATE, 0, 'NONE', 'not compressed'))
        audio.writeframes(struct.pack(f'<{len(samples)}h', *samples))


def align(mic_path, system_path, mic_offset, system_offset, frames, output):
    tracks = {'mic': read_track(mic_path), 'system': read_track(system_path)}
    offsets = {'mic': mic_offset, 'system': system_offset}
    if frames <= 0 or any(not values for values in tracks.values()):
        raise ValueError('tracks and timeline must be nonempty')
    if any(offsets[name] < 0 or offsets[name] + len(values) > frames
           for name, values in tracks.items()):
        raise ValueError('offsets must fit the entire tracks inside the timeline')
    output = Path(output)
    output.mkdir(mode=0o700)
    for name, values in tracks.items():
        offset = offsets[name]
        write_wav(output / f'{name}.wav', [0] * offset + list(values) + [0] * (frames - offset - len(values)))
    return {'frames': frames, 'sampleRate': RATE, 'offsetFrames': offsets,
            'inputSha256': {'mic': sha(mic_path), 'system': sha(system_path)},
            'outputSha256': {name: sha(output / f'{name}.wav') for name in tracks},
            'warning': 'Offsets are supplied by the operator; gaps and clock drift are not corrected.'}


def prepare(mic_path, system_path, output):
    mic, system = read_track(mic_path), read_track(system_path)
    gated, mask = gate(mic, system)
    output = Path(output)
    output.mkdir(mode=0o700)  # must be new; never overwrite recordings
    destination = output / 'mic-gated.wav'
    write_wav(destination, gated)
    return {'frames': len(mic), 'mutedFrames': sum(mask), 'sampleRate': RATE,
            'micSha256': sha(mic_path), 'systemSha256': sha(system_path),
            'gatedSha256': sha(destination), 'windowMs': 10, 'holdMs': 200,
            'thresholdRms': 128, 'lookaheadMsMax': 10}


def score(mic_path, system_path, turns, evaluator):
    mic, system = read_track(mic_path), read_track(system_path)
    if not mic or len(mic) != len(system):
        raise ValueError('tracks must share a nonempty aligned timeline')
    refs = source_references(turns, len(mic))
    results = {}
    with tempfile.TemporaryDirectory() as directory:
        reference_path = Path(directory) / 'reference.txt'
        for source, path in [('mic', mic_path), ('system', system_path)]:
            reference, terms = refs[source]
            results[source] = with_rate(evaluate_source(evaluator, path, reference_path, reference, terms))
    return {'frames': len(mic), 'sampleRate': RATE, 'sources': results,
            'audioSha256': {'mic': sha(mic_path), 'system': sha(system_path)},
            'limitations': 'File STT per channel; no T056 reconciliation, live latency or physical alignment measured.'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command', required=True)
    alignment = sub.add_parser('align')
    alignment.add_argument('mic', type=Path); alignment.add_argument('system', type=Path)
    alignment.add_argument('output', type=Path); alignment.add_argument('--mic-offset', type=int, required=True)
    alignment.add_argument('--system-offset', type=int, required=True); alignment.add_argument('--frames', type=int, required=True)
    prep = sub.add_parser('prepare')
    prep.add_argument('mic', type=Path); prep.add_argument('system', type=Path); prep.add_argument('output', type=Path)
    scoring = sub.add_parser('score')
    scoring.add_argument('mic', type=Path); scoring.add_argument('system', type=Path)
    scoring.add_argument('manifest', type=Path); scoring.add_argument('case')
    scoring.add_argument('--evaluator', type=Path, default=DEFAULT_EVALUATOR)
    args = parser.parse_args()
    try:
        if args.command == 'align':
            report = align(args.mic, args.system, args.mic_offset, args.system_offset, args.frames, args.output)
        elif args.command == 'prepare':
            report = prepare(args.mic, args.system, args.output)
        else:
            cases = json.loads(args.manifest.read_text(encoding='utf-8'))['cases']
            matches = [case for case in cases if case['id'] == args.case]
            if len(matches) != 1:
                raise ValueError('case must exist exactly once')
            report = score(args.mic, args.system, matches[0]['turns'], args.evaluator.resolve())
            report['case'] = args.case
            report['manifestSha256'] = sha(args.manifest)
        print(json.dumps(report, ensure_ascii=False, indent=2, sort_keys=True))
    except (ValueError, OSError, KeyError, TypeError, EOFError, wave.Error, subprocess.CalledProcessError) as error:
        sys.exit(f'T084 evaluation failed: {error}')


if __name__ == '__main__':
    main()
