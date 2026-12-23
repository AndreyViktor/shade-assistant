"""Exercise the Flexus entry with a simulated runtime. No session or gate runs here."""

import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[2]
CLI = """import json, os, shutil, subprocess, sys
node = shutil.which("node")
print(json.dumps({"args": sys.argv[1:], "no_color": os.environ.get("NO_COLOR"), "claude": shutil.which("claude"),
                  "node": subprocess.run([node, "--version"], capture_output=True, text=True).stdout.strip()
                  if node else None}))
raise SystemExit(int(os.environ.get("FAKE_EXIT", "0")))
"""


def executable(path: Path, text: str) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    path.chmod(0o755)
    return path


class FlexusEntryTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix="flexus-entry-test-")
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve() / "workspace"
        self.project = self.root / "consumer"
        (self.project / "scripts").mkdir(parents=True)
        # A major that no machine has, so the installed Node versions never interfere.
        (self.project / ".nvmrc").write_text("997.1.0\n", encoding="utf-8")
        self.wrapper = self.project / "scripts/run-flexus-tasks.py"
        shutil.copyfile(ROOT / "scripts/run-flexus-tasks.py", self.wrapper)
        self.home = self.root / "home"
        executable(self.home / ".local/bin/claude", "#!/bin/sh\n")
        self.bin = self.root / "bin"
        self.node(self.bin, "997.4.0")
        self.install(self.root / "flexus")

    def node(self, directory, version):
        executable(directory / "node", f"#!/bin/sh\necho v{version}\n")

    def install(self, flexus):
        executable(flexus / ".venv/bin/python", f'#!/bin/sh\nexec "{sys.executable}" "$@"\n')
        cli = flexus.with_name(f"{flexus.name}-runtime") / "scripts/flexus-worktree.py"
        cli.parent.mkdir(parents=True)
        cli.write_text(CLI, encoding="utf-8")
        return cli

    def invoke(self, *args, **variables):
        env = {"HOME": str(self.home), "PATH": f"{self.bin}{os.pathsep}/usr/bin{os.pathsep}/bin", **variables}
        return subprocess.run([sys.executable, str(self.wrapper), *args], cwd=self.root, env=env,
                              capture_output=True, text=True, check=False)

    def called(self, result):
        self.assertEqual((result.returncode, result.stderr), (0, ""))
        return json.loads(result.stdout)

    def test_runs_the_role_cycle_on_this_project_by_default(self):
        called = self.called(self.invoke("--tasks", "T001", "--harness", "claude-code", "--dry-run"))
        self.assertEqual(called["args"], ["run", "--project-dir", str(self.project),
                                          "--tasks", "T001", "--harness", "claude-code", "--dry-run"])
        self.assertEqual(called["claude"], str(self.home / ".local/bin/claude"))

    def test_forwards_other_commands_and_the_exit_status(self):
        called = self.called(self.invoke("cancel", "--reason", "quality"))
        self.assertEqual(called["args"], ["cancel", "--project-dir", str(self.project), "--reason", "quality"])
        self.assertEqual(self.invoke("status", FAKE_EXIT="3").returncode, 3)

    def test_disables_colors_that_would_split_the_red_evidence(self):
        for command in ("run", "tick"):
            self.assertEqual(self.called(self.invoke(command))["no_color"], "1")

    def test_finds_flexus_beside_the_workspace_and_in_the_explicit_location(self):
        self.install(self.root.parent / "flexus")
        shutil.rmtree(self.root / "flexus")
        self.called(self.invoke("status"))
        self.install(self.root / "other checkout")
        self.called(self.invoke("status", FLEXUS_DIR=str(self.root / "other checkout")))

    def test_missing_explicit_checkout_fails_without_fallback(self):
        result = self.invoke("status", FLEXUS_DIR=str(self.root / "missing"))
        self.assertEqual((result.returncode, result.stdout), (1, ""))
        self.assertIn("Confira FLEXUS_DIR", result.stderr)

    def test_missing_runtime_is_reported(self):
        shutil.rmtree(self.root / "flexus-runtime")
        result = self.invoke("--dry-run")
        self.assertEqual(result.returncode, 1)
        self.assertIn("flexus-worktree.py não encontrado", result.stderr)

    def test_replaces_a_different_node_with_the_project_version(self):
        self.node(self.bin, "20.0.0")
        self.node(self.home / ".nvm/versions/node/v997.1.0/bin", "997.1.0")
        self.assertEqual(self.called(self.invoke("--dry-run"))["node"], "v997.1.0")

    def test_refuses_to_run_without_the_project_node_but_keeps_the_controls(self):
        self.node(self.bin, "20.0.0")
        result = self.invoke("--dry-run")
        self.assertEqual((result.returncode, result.stdout), (1, ""))
        self.assertIn("Node 997 não encontrado", result.stderr)
        self.called(self.invoke("pause", "--now"))


if __name__ == "__main__":
    unittest.main()
