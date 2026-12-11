"""Exercise the opt-in wrapper with the exact Runner extracted into Flexus."""

import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[2]


class FlexusWrapperTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix="flexus-wrapper-test-")
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name) / "meeting-copilot"
        self.project = self.root / "consumer"
        (self.project / "docs").mkdir(parents=True)
        (self.project / "docs/TASKS.md").write_text(
            "| T001 | TODO | — | first | evidence |\n"
            "| T002 | TODO | T001 | second | evidence |\n",
            encoding="utf-8",
        )
        (self.project / "scripts").mkdir()
        self.wrapper = self.project / "scripts/run-flexus-tasks.py"
        shutil.copyfile(ROOT / "scripts/run-flexus-tasks.py", self.wrapper)
        self.flexus = self.root / "flexus"
        self.runner = self.flexus / "scripts/run-codex-tasks.py"
        self.runner.parent.mkdir(parents=True)
        baseline = (ROOT / "scripts/run-codex-tasks.py").read_text(encoding="utf-8")
        self.runner.write_bytes(baseline.encode("utf-8"))

    def invoke(self, *args, flexus_dir=None):
        env = os.environ.copy()
        env.pop("FLEXUS_DIR", None)
        if flexus_dir is not None:
            env["FLEXUS_DIR"] = str(flexus_dir)
        return subprocess.run(
            [sys.executable, str(self.wrapper), *args], cwd=self.root, env=env,
            capture_output=True, text=True, check=False,
        )

    def test_sibling_checkout_uses_consumer_root_and_forwards_flags(self):
        result = self.invoke("--tasks", "T001", "T002", "--max-tasks", "1", "--dry-run")
        self.assertEqual((result.returncode, result.stdout, result.stderr), (0, "Sequência selecionada: T001\n", ""))

    def test_flexus_checkout_beside_workspace_uses_consumer_root(self):
        self.flexus.rename(self.root.parent / "flexus")
        result = self.invoke("--tasks", "T001", "--dry-run")
        self.assertEqual((result.returncode, result.stdout, result.stderr), (0, "Sequência selecionada: T001\n", ""))

    def test_explicit_flexus_location_and_runner_exit_status(self):
        alternate = self.root / "flexus alternate checkout"
        self.flexus.rename(alternate)
        result = self.invoke("--tasks", "T002", "--dry-run", flexus_dir=alternate)
        self.assertEqual(result.returncode, 1)
        self.assertIn("dependências pendentes ou fora de ordem: T001", result.stderr)

    def test_legacy_project_dir_override_is_forwarded(self):
        result = self.invoke("--project-dir", str(self.root), "--dry-run")
        self.assertEqual(result.returncode, 1)
        self.assertIn(f"docs/TASKS.md não encontrado em {self.root.resolve()}", result.stderr)

    def test_missing_explicit_checkout_fails_without_fallback(self):
        result = self.invoke("--dry-run", flexus_dir=self.root / "missing")
        self.assertEqual(result.returncode, 1)
        self.assertIn("Confira FLEXUS_DIR", result.stderr)

    def test_rejects_unverified_runner(self):
        self.runner.write_text("raise SystemExit(42)\n", encoding="utf-8")
        result = self.invoke("--dry-run")
        self.assertEqual(result.returncode, 1)
        self.assertIn("o Runner Flexus difere do baseline validado para o piloto", result.stderr)
