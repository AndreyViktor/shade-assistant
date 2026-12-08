"""Exercise the local Opik 2.4.7 REST API with the two T094 fixture datasets."""

import json
import subprocess
import time
from contextlib import ExitStack
from datetime import datetime, timezone
from operator import itemgetter
from pathlib import Path
from uuid import UUID

import httpx
from uuid6 import uuid7

from pair_controls import run_pair

DATASET_CLI = Path(__file__).resolve().parents[1] / "prepare-opik-dataset.mts"
API = "http://127.0.0.1:15173/v1/private/"


def fixtures(split):
    raw = subprocess.check_output(["node", str(DATASET_CLI), split], timeout=30)
    rows = json.loads(raw)
    if not rows or any(
        row["synthetic"] is not True or row["split"] != split for row in rows
    ):
        raise ValueError(f"Expected synthetic {split} fixtures")
    return rows


def wait_for(description, check):
    deadline = time.monotonic() + 20
    while not check():
        if time.monotonic() >= deadline:
            raise RuntimeError(f"Readback timed out: {description}")
        time.sleep(0.5)


def delete_created(client, path):
    client.delete(path).raise_for_status()
    wait_for(f"deletion of {path}", lambda: client.get(path).status_code == 404)


def check_dataset(client, cleanup, project_id, name, rows):
    dataset_id = str(uuid7())
    path = f"datasets/{dataset_id}"
    descriptor = {
        "id": dataset_id,
        "name": name,
        "project_id": project_id,
        "visibility": "private",
    }
    client.post("datasets", json=descriptor).raise_for_status()
    cleanup.callback(delete_created, client, path)
    batch = {
        "dataset_id": dataset_id,
        "project_id": project_id,
        "items": [{"source": "sdk", "data": row} for row in rows],
    }
    client.put("datasets/items", json=batch).raise_for_status()
    by_case = itemgetter("case_id")
    expected = sorted(rows, key=by_case)

    def matches():
        page = client.get(f"{path}/items", params={"size": len(rows), "truncate": "false"})
        page.raise_for_status()
        saved = page.json()
        actual = [item["data"] for item in saved["content"]]
        return saved["total"] == len(rows) and sorted(actual, key=by_case) == expected

    wait_for(name, matches)
    dataset = client.get(path).raise_for_status().json()
    if dataset["project_id"] != project_id or dataset["visibility"] != "private":
        raise RuntimeError(f"Unexpected owner or visibility for {name}")
    versions = client.get(f"{path}/versions", params={"page": 1, "size": 1})
    version = versions.raise_for_status().json()["content"][0]
    print(f"{name}: {len(rows)} rows, {dataset_id}, {version['version_hash']}", flush=True)
    return dataset_id


def check_card(client, cleanup, project, project_id, row, card_text, label, value):
    trace_id = str(uuid7())
    path = f"traces/{trace_id}"
    card = {"card_id": f"synthetic-{label}", "text": card_text}
    timestamp = datetime.now(timezone.utc).isoformat()
    trace_input = {"case_id": row["case_id"]}
    trace_data = {
        "id": trace_id,
        "project_name": project,
        "name": "T094 synthetic card",
        "start_time": timestamp,
        "end_time": timestamp,
        "input": trace_input,
        "output": card,
        "metadata": {"provenance": "scripted-card-and-vote"},
    }
    client.post("traces", json=trace_data).raise_for_status()
    cleanup.callback(delete_created, client, path)
    wait_for(path, lambda: client.get(path).status_code == 200)
    score = {
        "name": "synthetic_card_vote",
        "value": value,
        "category_name": label,
        "source": "sdk",
    }
    scores = [{"id": trace_id, "project_name": project, **score}]
    client.put("traces/feedback-scores", json={"scores": scores}).raise_for_status()

    def matches():
        trace = client.get(path).raise_for_status().json()
        scores = trace.get("feedback_scores") or []
        return (
            trace["project_id"] == project_id
            and trace["input"] == trace_input
            and trace["output"] == card
            and len(scores) == 1
            and all(scores[0].get(key) == expected for key, expected in score.items())
        )

    wait_for(card["card_id"], matches)
    print(f"{card['card_id']}: {label} verified ({trace_id})", flush=True)


def main():
    development, holdout = (fixtures(split) for split in ("development", "holdout"))
    case = next(
        row for row in development
        if row["case_id"] == "t089-it-interview-v1.api-diagnosis.reference"
    )
    project = f"t094-synthetic-{uuid7()}"
    print(f"Temporary Opik project: {project}", flush=True)
    with (
        httpx.Client(base_url=API, trust_env=False, follow_redirects=False, timeout=10) as client,
        ExitStack() as cleanup,
    ):
        descriptor = {"name": project, "visibility": "private"}
        client.post("projects", json=descriptor).raise_for_status()
        response = client.post("projects/retrieve", json={"name": project})
        result = response.raise_for_status().json()
        if result["name"] != project or result["visibility"] != "private":
            raise RuntimeError("Created project identity mismatch")
        project_id = str(UUID(result["id"]))
        cleanup.callback(delete_created, client, f"projects/{project_id}")
        dataset_id = check_dataset(
            client, cleanup, project_id, project + "-development", development
        )
        check_dataset(client, cleanup, project_id, project + "-holdout", holdout)
        for card_text, label, value in (
            ("Compare a latência por rota antes e depois da mudança.", "useful", 1),
            ("A causa foi certamente o banco de dados.", "incorrect", 0),
        ):
            check_card(client, cleanup, project, project_id, case, card_text, label, value)
        run_pair(
            client, cleanup, project, project_id, dataset_id, development,
            wait_for, delete_created,
        )
    print("Deletion verified for both traces, both datasets and the temporary project.")


if __name__ == "__main__":
    main()
