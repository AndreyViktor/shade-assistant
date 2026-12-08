"""Publish a completed T096 comparison to the private, loopback-only Opik."""

import argparse
import json
from contextlib import ExitStack
from datetime import datetime, timezone
from importlib import import_module
from pathlib import Path
from uuid import UUID

import httpx
from uuid6 import uuid7

evaluation = import_module("evaluate-sessions")
opik = import_module("check-synthetic")


def register_prompts(client, cleanup, project, project_id, original, candidate):
    prompt_ids = set()
    versions = {}
    for digest, instructions in (original, candidate):
        version = client.post("prompts/versions", json={
            "name": project + "-interview", "project_id": project_id,
            "version": {"template": instructions, "type": "mustache"},
            "template_structure": "text",
        }).raise_for_status().json()
        prompt_id = version["prompt_id"]
        if prompt_id not in prompt_ids:
            cleanup.callback(opik.delete_created, client, f"prompts/{prompt_id}")
            prompt_ids.add(prompt_id)
        saved = client.get(f"prompts/versions/{version['id']}").raise_for_status().json()
        evaluation.require(evaluation.digest(saved["template"].encode()) == digest,
                           "Opik prompt version does not match the frozen instructions")
        versions[digest] = {"prompt_id": prompt_id, "commit": saved["commit"]}
    evaluation.require(len(prompt_ids) == 1 and len({v["commit"] for v in versions.values()}) == 2,
                       "Opik must store both versions of the same prompt")
    return versions


def experiment(client, cleanup, project, dataset, arm, rows, versions, report, reviewed):
    experiment_id = str(uuid7())
    name = f"{project}-{arm}"
    client.post("experiments", json={
        "id": experiment_id, "name": name, "dataset_name": dataset, "project_name": project,
        "metadata": {
            "rubric": report["rubric"]["id"], "review": report["review"],
            "candidate": report["candidate"], "parent": report["parent"],
            "prompt": versions[report["candidate"] if arm == "prompt" else report["parent"]],
            "model": report["alternative_model" if arm == "model" else "baseline_model"],
            "reported_models": report["reported_models"][arm],
        },
    }).raise_for_status()

    def delete_experiment():
        client.post("experiments/delete", json={"ids": [experiment_id]}).raise_for_status()
        opik.wait_for(experiment_id, lambda: client.get(f"experiments/{experiment_id}").status_code == 404)

    cleanup.callback(delete_experiment)
    expected = {}
    records = []
    for case, (dataset_item, context) in rows.items():
        graded = report["pairs"][case][arm]
        output = reviewed[graded["id"]]["output"]
        scores = {key: int(graded[key]) for key in ("format", "passed", "critical")}
        scores.update({key: int(value) for key, value in (graded["checks"] or {}).items()})
        trace_id = str(uuid7())
        timestamp = datetime.now(timezone.utc).isoformat()
        records.append({
            "dataset_item_id": dataset_item,
            "trace": {"id": trace_id, "name": name, "project_name": project,
                      "start_time": timestamp, "end_time": timestamp, "input": context,
                      "output": {"response": output}},
            "feedback_scores": [{"name": key, "value": value, "source": "sdk"}
                                for key, value in scores.items()],
        })
        expected[dataset_item] = (trace_id, scores)
    client.put("experiments/items/bulk", json={
        "experiment_id": experiment_id, "experiment_name": name, "dataset_name": dataset,
        "project_name": project, "items": records,
    }).raise_for_status()
    for record in records:
        cleanup.callback(opik.delete_created, client, f"traces/{record['trace']['id']}")
    return experiment_id, expected


def publish(work, keep):
    development = evaluation.read(work / "development.json")
    candidate = evaluation.read(work / "candidate.json")
    report = evaluation.read(work / "report.json")
    blind = evaluation.read(work / "review.json")["items"]
    evaluation.require(report["review"] == evaluation.fingerprint(blind), "Review changed after grading")
    reviewed = {item["id"]: item for item in blind}
    project = f"meeting-copilot-t096-{uuid7()}"
    with (
        httpx.Client(base_url=opik.API, trust_env=False, follow_redirects=False, timeout=15) as client,
        ExitStack() as cleanup,
    ):
        client.post("projects", json={"name": project, "visibility": "private"}).raise_for_status()
        result = client.post("projects/retrieve", json={"name": project}).raise_for_status().json()
        project_id = str(UUID(result["id"]))
        cleanup.callback(opik.delete_created, client, f"projects/{project_id}")
        evaluation.require(result["name"] == project and result["visibility"] == "private",
                           "Expected a private Opik project")
        versions = register_prompts(
            client, cleanup, project, project_id,
            (report["parent"], development["cases"][0]["request"]["instructions"]),
            (report["candidate"], candidate["instructions"]),
        )
        dev = [{"case_id": row["case"], "input": evaluation.context(row["request"]),
                "feedback": [{"card": link["card"], "vote": link["vote"]} for link in row["feedback"]]}
               for row in development["cases"]]
        dev_id = opik.check_dataset(client, cleanup, project_id, f"{project}-development", dev)
        holdout = [{"case_id": case, "input": reviewed[arms["baseline"]["id"]]["context"]}
                   for case, arms in report["pairs"].items()]
        dataset_name = f"{project}-holdout"
        dataset_id = opik.check_dataset(client, cleanup, project_id, dataset_name, holdout)
        items_path = f"datasets/{dataset_id}/items"
        page = client.get(items_path, params={"size": len(holdout)}).raise_for_status().json()
        rows = {item["data"]["case_id"]: (item["id"], item["data"]["input"]) for item in page["content"]}
        experiments = {}
        expected = {}
        for arm in evaluation.ARMS:
            experiments[arm], entries = experiment(client, cleanup, project, dataset_name, arm, rows, versions,
                                                   report, reviewed)
            expected.update({(item, experiments[arm]): record for item, record in entries.items()})

        def matches():
            response = client.get(items_path + "/experiments/items", params={
                "size": len(holdout), "truncate": "false", "experiment_ids": json.dumps(list(experiments.values())),
            }).raise_for_status().json()
            return {
                (item["id"], run["experiment_id"]): (
                    run["trace_id"], {score["name"]: score["value"] for score in run.get("feedback_scores") or []}
                )
                for item in response["content"] for run in item.get("experiment_items") or []
            } == expected

        opik.wait_for("three paired T096 experiments and their review scores", matches)
        publication = {"project": project, "project_id": project_id, "prompt_versions": versions,
                       "datasets": {"development": dev_id, "holdout": dataset_id}, "experiments": experiments,
                       "retained": keep}
        if keep:
            evaluation.save(work / "opik-publication.json", publication)
            cleanup.pop_all()
    if not keep:
        evaluation.save(work / "opik-verification.json", publication)
    print(f"Verified three Opik experiments, {'retained in a private project' if keep else 'temporary data deleted'}.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("work", type=Path)
    parser.add_argument("--keep", action="store_true", help="Keep the private project for local review")
    args = parser.parse_args()
    evaluation.guard(lambda: publish(args.work, args.keep))
