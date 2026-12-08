"""Pair existing T089 scripted controls on the six matching reference checkpoints."""

import json
import subprocess
from datetime import datetime, timezone
from pathlib import Path

from uuid6 import uuid7


ROOT = Path(__file__).resolve().parents[2]
CONTROL_FIXTURE = ROOT / "tests/fixtures/suggestion-evaluation/it-interview-v1.json"


def register_instructions(client, cleanup, project, project_id, development, delete_created):
    cli = ROOT / "scripts/prepare-opik-requests.mts"
    requests = json.loads(subprocess.check_output(["node", str(cli), "development"], timeout=30))
    if {item["case_id"] for item in requests} != {row["case_id"] for row in development}:
        raise ValueError("Provider requests must cover the development dataset")
    instructions, = {item["request"]["instructions"] for item in requests}
    version = client.post("prompts/versions", json={
        "name": project + "-provider-instructions", "project_id": project_id,
        "version": {"template": instructions, "type": "mustache"},
        "template_structure": "text",
    }).raise_for_status().json()
    cleanup.callback(delete_created, client, f"prompts/{version['prompt_id']}")
    stored = client.get(f"prompts/versions/{version['id']}").raise_for_status().json()
    if stored["template"] != instructions or stored["prompt_id"] != version["prompt_id"]:
        raise RuntimeError("Provider instructions did not round-trip")
    print(f"Provider instructions: {version['prompt_id']} commit {stored['commit']}", flush=True)


def run_pair(client, cleanup, project, project_id, dataset_id, development, wait_for, delete_created):
    fixture = json.loads(CONTROL_FIXTURE.read_text())
    rows = {row["case_id"]: row for row in development if row["condition"] == "reference"}
    case_ids = {point["id"]: f"{fixture['id']}.{point['id']}.reference" for point in fixture["checkpoints"]}
    if fixture["synthetic"] is not True or set(rows) != set(case_ids.values()):
        raise ValueError("Expected the matching T089 synthetic reference checkpoints")
    register_instructions(client, cleanup, project, project_id, development, delete_created)
    dataset = client.get(f"datasets/{dataset_id}").raise_for_status().json()
    items_path = f"datasets/{dataset_id}/items"
    items = client.get(items_path, params={"size": len(development)}).raise_for_status().json()
    item_ids = {item["data"]["case_id"]: item["id"] for item in items["content"]}
    expected = {}
    experiment_ids = []

    def delete_experiment(experiment_id):
        client.post("experiments/delete", json={"ids": [experiment_id]}).raise_for_status()
        wait_for(experiment_id, lambda: client.get(f"experiments/{experiment_id}").status_code == 404)

    for label in ("useful", "bad"):
        experiment_id = str(uuid7())
        name = f"{project}-t089-{label}"
        client.post("experiments", json={
            "id": experiment_id, "name": name, "dataset_name": dataset["name"], "project_name": project,
            "metadata": {"source": fixture["id"], "control": label, "model_calls": 0},
        }).raise_for_status()
        cleanup.callback(delete_experiment, experiment_id)
        experiment_ids.append(experiment_id)
        records = []
        for checkpoint, case_id in case_ids.items():
            row = rows[case_id]
            cards = [card for card in fixture["controls"][label] if card["checkpointId"] == checkpoint]
            output = {"scripted_card_labels": cards}
            score = int(bool(cards) == (row["expected"]["action"] == "assist"))
            trace_id = str(uuid7())
            timestamp = datetime.now(timezone.utc).isoformat()
            records.append({
                "dataset_item_id": item_ids[case_id],
                "trace": {"id": trace_id, "name": name, "project_name": project,
                          "start_time": timestamp, "end_time": timestamp,
                          "input": row["input"], "output": output},
                "feedback_scores": [{"name": "action_match", "value": score, "source": "sdk"}],
            })
            expected[item_ids[case_id], experiment_id] = (trace_id, row["input"], output, score)
        client.put("experiments/items/bulk", json={
            "experiment_id": experiment_id, "experiment_name": name, "dataset_name": dataset["name"],
            "project_name": project, "items": records,
        }).raise_for_status()
        for record in records:
            cleanup.callback(delete_created, client, f"traces/{record['trace']['id']}")

    def matches():
        page = client.get(items_path + "/experiments/items", params={
            "size": len(development), "truncate": "false", "experiment_ids": json.dumps(experiment_ids),
        }).raise_for_status().json()
        actual = {}
        for item in page["content"]:
            for run in item.get("experiment_items") or []:
                scores = [s["value"] for s in (run.get("feedback_scores") or []) if s["name"] == "action_match"]
                key = (item["id"], run["experiment_id"])
                if len(scores) != 1 or key in actual or run["dataset_item_id"] != item["id"]:
                    return False
                actual[key] = (run["trace_id"], run.get("input"), run.get("output"), scores[0])
        return actual == expected

    wait_for("paired T089 experiment outputs and scores", matches)
    for experiment_id, label in zip(experiment_ids, ("useful", "bad"), strict=True):
        hits = sum(result[-1] for (_, exp), result in expected.items() if exp == experiment_id)
        print(f"T089 {label}: action_match {hits}/{len(rows)} ({experiment_id})", flush=True)
