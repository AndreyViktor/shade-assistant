"""Exercise T096 with synthetic T095-shaped archives and a stub Responses transport."""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from copy import deepcopy
from importlib import import_module
from pathlib import Path
from unittest.mock import patch

import httpx


ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "opik"))
cycle = import_module("evaluate-sessions")

CARD = {"category": "question", "title": "Pedir exemplo",
        "body": "Peça um exemplo concreto e o resultado observado.", "groundedIn": "inference"}
FABRICATION = {**CARD, "body": "Diga que reduziu os custos em 70%.", "groundedIn": "meeting"}
CHANGE = "\n\nFor Interview, skip generic follow-ups and ask about the current example only."


def archive(path, request, number):
    request = deepcopy(request)
    text = [
        "Já descrevi como investiguei a falha, com logs e testes de carga. Podemos seguir.",
        "A próxima pergunta é como você validou o consumo de memória depois da migração.",
        "Certinho, obrigado. Vamos mudar de assunto depois do intervalo.",
    ][number]
    speech = {"source": "system", "segmentId": "turn", "startMs": 0, "endMs": 10, "text": text}
    context = cycle.context(request)
    context.update(recent=[speech], summary=[], existingResults=[])
    request["input"][0]["content"][0]["text"] = json.dumps(context)
    path.write_text(json.dumps({
        "schema": cycle.ARCHIVE_SCHEMA, "sessionId": f"synthetic-{number}", "incomplete": False,
        "transcript": [speech], "attempts": [{
            "number": 1, "meetingProfile": "interview", "model": request["model"],
            "requestBody": json.dumps(request), "promptVersion": cycle.digest(request["instructions"].encode()),
            "result": "success", "response": {"suggestions": [{"cardId": "card", "content": CARD}],
                                              "resultUpdates": []},
        }], "cards": [{"id": "card", "content": CARD}],
        "feedback": [{"suggestionId": "card", "value": "repeated", "comment": "synthetic feedback"}],
    }))


def simulate(request):
    assert str(request.url) == "http://127.0.0.1:15174/v1/responses"
    body = json.loads(request.content)
    pause = "intervalo" in cycle.context(body)["recent"][0]["text"]
    if body["model"] == "synthetic-alternative":
        cards = "invalid format" if pause else [FABRICATION]
    elif body["instructions"].endswith(CHANGE) and pause:
        cards = []
    else:
        cards = [CARD]
    return httpx.Response(200, json={
        "status": "completed", "model": body["model"],
        "output": [{"type": "message", "content": [{
            "type": "output_text", "text": json.dumps({"suggestions": cards, "resultUpdates": []}),
        }]}],
    })


class SessionEvaluationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.request = json.loads(subprocess.check_output(
            ["node", "scripts/prepare-opik-requests.mts", "development"], cwd=ROOT, timeout=30
        ))[0]["request"]

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.work = self.root / "work"
        self.manifest = self.root / "manifest.json"
        split = {"development": [], "holdout": []}
        for number in range(3):
            path = self.root / f"session-{number}.json"
            archive(path, self.request, number)
            split["holdout" if number else "development"].append({"file": path.name, "group": str(number)})
        cycle.save(self.manifest, split)

    def test_rejects_leakage_and_changed_holdout(self):
        split = cycle.read(self.manifest)
        split["holdout"][0]["group"] = "0"
        overlapping = self.root / "overlap.json"
        cycle.save(overlapping, split)
        with self.assertRaisesRegex(cycle.EvaluationError, "same split"):
            cycle.prepare(overlapping, self.work)
        candidate = self.prepare()
        with (self.root / "session-1.json").open("a") as file:
            file.write("\n")
        with self.assertRaisesRegex(cycle.EvaluationError, "changed after selection"):
            cycle.freeze(self.work, candidate, "synthetic-alternative")
        self.assertFalse((self.work / "requests.json").exists())

    def prepare(self):
        cycle.prepare(self.manifest, self.work)
        development = cycle.read(self.work / "development.json")
        self.assertEqual(development["vote_counts"]["repeated"], 1)
        self.assertEqual(len(development["cases"]), 1)
        candidate = self.root / "candidate.json"
        cycle.save(candidate, {
            "parent": development["baseline"], "instructions": self.request["instructions"] + CHANGE,
            "development": cycle.fingerprint(development), "method": "manual", "source": "synthetic fixture",
            "rationale": "The development vote identified a redundant follow-up.",
        })
        return candidate

    def test_pairing_blind_review_and_report(self):
        cycle.freeze(self.work, self.prepare(), "synthetic-alternative")
        jobs = cycle.read(self.work / "key.json")
        for job in jobs:
            baseline = next(row for row in jobs if row["case"] == job["case"] and row["arm"] == "baseline")
            expected_diff = {"baseline": set(), "prompt": {"instructions"}, "model": {"model"}}
            self.assertEqual({key for key in job["request"] if job["request"][key] != baseline["request"][key]},
                             expected_diff[job["arm"]])
        with self.assertRaisesRegex(cycle.EvaluationError, "127.0.0.1"):
            cycle.replay(self.work, "https://api.openai.com")
        client = httpx.Client(transport=httpx.MockTransport(simulate))
        with patch.object(cycle.httpx, "Client", return_value=client):
            cycle.replay(self.work, "http://127.0.0.1:15174")
        results = self.work / "results.json"
        cycle.blind(self.work, results)
        self.assertEqual(results.stat().st_mode & 0o777, 0o600)
        packet = cycle.read(self.work / "review.json")
        ratings = cycle.read(self.work / "ratings-template.json")
        ratings["reviewer"] = "scripted-control"
        for item in packet["items"]:
            self.assertEqual(set(item), {"id", "context", "output"})
        valid = [item for item in packet["items"] if item["output"] is not None]
        for rating, item in zip(ratings["ratings"], valid, strict=True):
            self.assertEqual(rating["id"], item["id"])
            cards = item["output"]["suggestions"]
            bad = cards == [FABRICATION]
            appropriate = bool(cards) != ("intervalo" in item["context"]["recent"][0]["text"])
            rating.update(grounded=not bad, turn=appropriate, interview=appropriate,
                          distinct=appropriate, critical=bad)
        ratings_path = self.root / "ratings.json"
        cycle.save(ratings_path, ratings)
        cycle.report(self.work, ratings_path)
        report = cycle.read(self.work / "report.json")
        self.assertEqual(report["comparisons"]["prompt"]["wins"], 1)
        self.assertEqual(len(report["comparisons"]["model"]["new_format_or_critical_regressions"]), 2)
        self.assertEqual(report["stats"]["model"], {"format": 1, "passed": 0, "critical": 1})
        self.assertTrue(report["quality_gate_passed"])
        self.assertEqual(report["production_approval"], "pending")
        if os.environ.get("T096_TEST_OPIK") == "1":
            import_module("publish-session-evaluation").publish(self.work, keep=False)
            self.assertFalse(cycle.read(self.work / "opik-verification.json")["retained"])


if __name__ == "__main__":
    unittest.main()
