#!/usr/bin/env python3
"""Download only the pinned T086 Core ML model, checking SHA-256 for every file."""
import hashlib
import urllib.request
from pathlib import Path

REV = 'ae9a27ab45dc0aa3abede7d2d6bad2b7a69aa6d1'
BASE = f'https://huggingface.co/FluidInference/diar-streaming-sortformer-coreml/resolve/{REV}/SortformerNvidiaLow_v2.1.mlmodelc/'
ROOT = Path('/private/tmp/t086-model/SortformerNvidiaLow_v2.1.mlmodelc')
FILES = {
    'analytics/coremldata.bin': '16207cdb2d0bd6e7d48ea79412f71f9d26ca44526bcafaace8e7b3f0bb8f8511',
    'coremldata.bin': '15915155a11bcbd655b4c40fb7781f76c42645af8277d060c05120d691df430d',
    'metadata.json': '52200efd0f58694635a36c0284948163b7d0a78a6f32a72a429b2fe1d2069fb7',
    'model0/analytics/coremldata.bin': '5a8281049b2a65a3be541cfd9f949e84b8fe1c5251ce90e46da1626fed54e58a',
    'model0/coremldata.bin': 'd4da26a4f13778a7bcba8c5adb7834558315803984b723b6e9ea98839ebd41c6',
    'model0/model.mil': '3b36789490c655d9c38c2b3e544c0ba94c838f709669b2694542da89e4662a5f',
    'model0/weights/0-weight.bin': '88a98803e35186b1dfb41d7f748f7cee5093bb6efeb117f56953c17549792fa4',
    'model1/analytics/coremldata.bin': '5a8281049b2a65a3be541cfd9f949e84b8fe1c5251ce90e46da1626fed54e58a',
    'model1/coremldata.bin': '0fd4ee4c405f33d5c9244d323c3a6abca6fd23d3bd31fcba4ce79789631b1043',
    'model1/model.mil': '875ecfada1d573647874e9b66e6a18662d4e7571fe6886e81e2187eb62ee9c4b',
    'model1/weights/1-weight.bin': 'e98531d7e961c3e8c43f8f1266abd6bbc110e11c52cda4d75a506f7fab53f2d4',
}

if ROOT.exists():
    raise SystemExit('Choose a fresh /private/tmp/t086-model directory')
for name, expected in FILES.items():
    dest = ROOT / name
    dest.parent.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha256()
    with urllib.request.urlopen(BASE + name, timeout=120) as response, dest.open('xb') as out:
        while chunk := response.read(1048576):
            digest.update(chunk)
            out.write(chunk)
    if digest.hexdigest() != expected:
        raise SystemExit(f'Hash mismatch: {name}')
    print(name, expected, flush=True)
