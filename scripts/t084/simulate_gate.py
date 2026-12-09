#!/usr/bin/env python3
"""Offline sample-aligned gate experiment; never opens an audio device."""
import argparse
import json
import math
import struct
import wave
from pathlib import Path

RATE = 16000
WINDOW = 160  # 10 ms; deliberately idealized lookahead of at most one window
THRESHOLD = 128
HOLD = 20  # 200 ms after activity


def gate(mic, system):
    if len(mic) != len(system) or not mic:
        raise ValueError('tracks must be nonempty and have identical lengths')
    result, mask = [], []
    remaining = 0
    for start in range(0, len(mic), WINDOW):
        chunk = system[start:start + WINDOW]
        active = math.sqrt(sum(x * x for x in chunk) / len(chunk)) > THRESHOLD
        if active:
            remaining = HOLD
        blocked = active or remaining > 0
        if not active and remaining:
            remaining -= 1
        n = len(chunk)
        result.extend([0] * n if blocked else mic[start:start + n])
        mask.extend([blocked] * n)
    return result, mask


def read_track(path):
    with wave.open(str(path), 'rb') as f:
        if (f.getnchannels(), f.getsampwidth(), f.getframerate(), f.getcomptype()) != (1, 2, RATE, 'NONE'):
            raise ValueError('expected mono PCM16 16 kHz')
        n = f.getnframes()
        data = f.readframes(n)
    if len(data) != n * 2:
        raise ValueError('truncated audio')
    return struct.unpack(f'<{n}h', data)


def analyze(mic, system):
    # Model a 100 ms delay and 25% linear echo, not a real acoustic path.
    delay = RATE // 10
    echo = [0] * min(delay, len(mic)) + [round(v / 4) for v in system[:max(0, len(mic) - delay)]]
    mixed = [max(-32768, min(32767, m + e)) for m, e in zip(mic, echo)]
    _, mask = gate(mixed, system)
    def energy(values, selection):
        return sum(v * v for v, selected in zip(values, selection) if selected)
    all_frames = [True] * len(mic)
    return {
        'frames': len(mic), 'mutedFrames': sum(mask),
        'micEnergyTotal': energy(mic, all_frames), 'micEnergyMuted': energy(mic, mask),
        'echoEnergyTotal': energy(echo, all_frames), 'echoEnergyMuted': energy(echo, mask),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('corpus', type=Path)
    args = parser.parse_args()
    manifest = json.loads((args.corpus / 'manifest.json').read_text())
    reports = []
    for case in manifest['cases']:
        mic = read_track(args.corpus / case['tracks']['mic']['file'])
        system = read_track(args.corpus / case['tracks']['system']['file'])
        reports.append({'case': case['id'], 'condition': case['condition'], **analyze(mic, system)})
    print(json.dumps({'rate': RATE, 'windowMs': 10, 'holdMs': 200,
                      'thresholdRms': THRESHOLD, 'echoDelayMs': 100,
                      'echoGain': 0.25, 'cases': reports}, indent=2))


if __name__ == '__main__':
    main()
