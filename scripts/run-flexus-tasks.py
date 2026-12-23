#!/usr/bin/env python3
"""Run the Flexus role cycle on this checkout, with the Node version and the harness that it needs in PATH."""

import os
from pathlib import Path
import shutil
import subprocess
import sys


COMMANDS = ("run", "status", "pause", "cancel", "tick", "schedule")
NODE_COMMANDS = ("run", "tick", "schedule")


def locate_flexus(project: Path) -> Path:
    configured = os.environ.get("FLEXUS_DIR")
    candidates = ([Path(configured).expanduser()] if configured
                  else [project.parent / "flexus", project.parent.parent / "flexus"])
    for candidate in candidates:
        if candidate.is_dir():
            return candidate.resolve()
    raise RuntimeError(f"checkout do Flexus não encontrado em {candidates[-1]}. Confira FLEXUS_DIR.")


def node_major(node: str) -> int:
    result = subprocess.run([node, "--version"], capture_output=True, text=True, check=False)
    major = result.stdout.strip().lstrip("v").split(".")[0]
    return int(major) if major.isdigit() else 0


def tools_path(project: Path) -> str:
    """Return PATH with the Node major of .nvmrc first and the default directory of the Claude Code CLI last."""
    version = (project / ".nvmrc").read_text(encoding="utf-8").strip().lstrip("v")
    path = os.environ.get("PATH", os.defpath)
    path = os.pathsep.join([path, str(Path.home() / ".local/bin")])
    required = int(version.split(".")[0])
    current = shutil.which("node", path=path)
    if current and node_major(current) == required:
        return path
    for directory in (Path.home() / f".nvm/versions/node/v{version}/bin", Path("/opt/homebrew/bin"),
                      Path("/usr/local/bin")):
        node = directory / "node"
        if node.is_file() and node_major(str(node)) == required:
            return os.pathsep.join([str(directory), path])
    raise RuntimeError(f"Node {required} não encontrado. Instale a versão de .nvmrc ou coloque-a no PATH.")


def main() -> int:
    project = Path(__file__).resolve().parent.parent
    arguments = sys.argv[1:]
    command = arguments.pop(0) if arguments and arguments[0] in COMMANDS else "run"
    try:
        flexus = locate_flexus(project)
        python = flexus / ".venv/bin/python"
        cli = flexus.with_name(f"{flexus.name}-runtime") / "scripts/flexus-worktree.py"
        for required in (python, cli):
            if not required.is_file():
                raise RuntimeError(f"{required} não encontrado. Instale o runtime conforme o guia do Flexus.")
        environment = dict(os.environ)
        # Flexus looks for the RED test name and cause in the raw gate output, and color codes split them.
        environment["NO_COLOR"] = "1"
        if command in NODE_COMMANDS:
            environment["PATH"] = tools_path(project)
        os.execve(python, [str(python), str(cli), command, "--project-dir", str(project), *arguments], environment)
    except (OSError, RuntimeError, ValueError) as exc:
        print(f"ERRO: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
