#!/usr/bin/env python3
"""Run the verified Flexus baseline for this Meeting Copilot checkout."""

from hashlib import sha256
import os
from pathlib import Path
import subprocess
import sys


RUNNER_SHA256 = "ba8090f5a8cce448cb6801ff1457d36807f6c6e2743beb358f62dc649495acb5"


def main() -> int:
    project = Path(__file__).resolve().parent.parent
    configured = os.environ.get("FLEXUS_DIR")
    runner_path = Path("scripts/run-codex-tasks.py")
    if configured:
        runner = Path(configured).expanduser() / runner_path
    else:
        runner = project.parent / "flexus" / runner_path
        if not runner.is_file():
            runner = project.parent.parent / "flexus" / runner_path
    try:
        if sha256(runner.read_bytes()).hexdigest() != RUNNER_SHA256:
            print(f"ERRO: o Runner Flexus difere do baseline validado para o piloto: {runner}", file=sys.stderr)
            return 1
        command = [sys.executable, str(runner), "--project-dir", str(project), *sys.argv[1:]]
        if os.name == "nt":
            # No Windows, execv encerra o processo pai com 0 e perde o código de saída do Runner.
            return subprocess.run(command, check=False).returncode
        os.execv(sys.executable, command)
    except OSError as exc:
        print(f"ERRO: não foi possível iniciar o Runner Flexus em {runner}. Confira FLEXUS_DIR. {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
