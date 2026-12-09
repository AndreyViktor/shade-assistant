#!/usr/bin/env python3
"""Remove the unused text-normalization binary from a temporary FluidAudio checkout."""
import subprocess
from pathlib import Path

ROOT = Path('/private/tmp/t086-fluidaudio')
EXPECTED = '4f2da071b5c4d2fd948676163fb55a4a78e5de3c'
commit = subprocess.check_output(['git', '-C', str(ROOT), 'rev-parse', 'HEAD'], text=True).strip()
if commit != EXPECTED:
    raise SystemExit('Unexpected FluidAudio revision')
path = ROOT / 'Package@swift-6.2.swift'
original = subprocess.check_output(['git', '-C', str(ROOT), 'show', 'HEAD:Package@swift-6.2.swift'], text=True)
if path.read_text() != original:
    raise SystemExit('Temporary manifest is already modified')
start = original.index('                .target(\n                    name: "NemoTextProcessing"')
end = original.index('                .target(name: "LuxTtsG2pResources"', start)
modified = original[:start] + original[end:]
start = modified.index('        .binaryTarget(\n            name: "NemoTextProcessing"')
end = modified.index('        .target(\n            name: "FastClusterWrapper"', start)
path.write_text(modified[:start] + modified[end:])
