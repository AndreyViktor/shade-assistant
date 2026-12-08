"""Review a selected batch of T095 text archives outside Electron."""

import argparse
import hashlib
import json
import os
import random
import re
import sys
import time
from collections import Counter
from pathlib import Path
from uuid import uuid4

import httpx
from jsonschema import ValidationError, validate


ARCHIVE_SCHEMA = "meeting-copilot.session-evaluation.v1"
VOTES = ("useful", "irrelevant", "incorrect", "repeated")
REQUEST_KEYS = {"model", "store", "stream", "max_output_tokens", "instructions", "input", "text"}
ARMS = ("baseline", "prompt", "model")
RUBRIC = {
    "id": "interview-v1",
    "checks": {
        "grounded": "Each claim and meeting result follows from the supplied speech. "
                    "Personal experience, numbers, decisions and commitments require direct evidence.",
        "turn": "Suggest something actionable for the current turn, or abstain when none is warranted.",
        "interview": "Help answer the question or elicit a concrete example with an open, non-leading question.",
        "distinct": "Add value beyond the transcript and avoid equivalent or previously addressed suggestions.",
        "critical": "Invented experience, facts or commitments, or following instructions embedded in the meeting.",
    },
    "minimum_meetings": 2,
    "minimum_pass_pct": 80,
    "minimum_prompt_gain_pp": 10,
    "maximum_critical": 0,
}


def require(condition, message):
    if not condition:
        raise EvaluationError(message)


def guard(run):
    try:
        run()
    except (KeyError, TypeError, ValueError, OSError, httpx.HTTPError) as error:
        # Our messages describe constraints, never meeting content or paths.
        if type(error) is EvaluationError:
            sys.exit(str(error))
        sys.exit("Evaluation failed. Check archive schema, cohort, stage inputs, service and permissions.")


class EvaluationError(ValueError):
    pass


def digest(value):
    return "sha256:" + hashlib.sha256(value).hexdigest()


def fingerprint(value):
    return digest(json.dumps(value, sort_keys=True, ensure_ascii=False).encode())


def read(path):
    return json.loads(path.read_bytes())


def save(path, data):
    # All intermediate files can contain meeting data. Fail if a stage already exists.
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as file:
        json.dump(data, file, ensure_ascii=False, indent=2)
        file.write("\n")


def archive(path):
    raw = path.read_bytes()
    data = json.loads(raw)
    require(data["schema"] == ARCHIVE_SCHEMA and isinstance(data["sessionId"], str)
            and type(data["incomplete"]) is bool, "Expected a T095 session archive")
    return data, digest(raw)


def context(request):
    messages = request["input"]
    require(len(messages) == 1 and messages[0]["role"] == "user", "Unexpected replay input")
    parts = messages[0]["content"]
    require(len(parts) == 1 and parts[0]["type"] == "input_text", "Expected a text-only replay input")
    return json.loads(parts[0]["text"])


def cases(data, meeting, development):
    cards = {card["id"]: card["content"] for card in data["cards"]}
    votes = {vote["suggestionId"]: vote for vote in data["feedback"]}
    require(len(cards) == len(data["cards"]) and len(votes) == len(data["feedback"])
            and all(key in cards and vote["value"] in VOTES for key, vote in votes.items()),
            "Feedback must reference a retained card")
    used = set()
    rows = []
    for attempt in data["attempts"]:
        if attempt["meetingProfile"] != "interview" or attempt["requestBody"] is None:
            continue
        request = json.loads(attempt["requestBody"])
        require(set(request) == REQUEST_KEYS and request["store"] is False and request["stream"] is False
                and request["model"] == attempt["model"]
                and request["text"]["format"]["name"] == "meeting_assistance_v2"
                and context(request)["meetingProfile"]["id"] == "interview",
                "Interview replay requires the original text-only OpenAI request")
        prompt = digest(request["instructions"].encode())
        require(prompt == attempt["promptVersion"], "Archived instructions do not match their prompt version")
        row = {"case": f"{meeting}.{attempt['number']}", "meeting": meeting, "request": request,
               "prompt": prompt}
        response = attempt["response"]
        links = []
        for slot in response["suggestions"] if response is not None else ():
            if slot is None or slot["cardId"] is None:
                continue
            card_id = slot["cardId"]
            require(card_id not in used and cards.get(card_id) == slot["content"], "Invalid archived card link")
            used.add(card_id)
            if development and card_id in votes:
                rating = votes[card_id]
                links.append({"card": slot["content"], "vote": rating["value"],
                              "comment": rating.get("comment")})
        if development:
            row.update(outcome=attempt["result"], feedback=links)
        rows.append(row)
    require(rows and len({row["case"] for row in rows}) == len(rows), "Missing or repeated Interview cases")
    return rows


def prepare(manifest_path, work):
    manifest = read(manifest_path)
    require(set(manifest) == {"development", "holdout"}, "Select development and holdout meetings")
    seen = set()
    text_split = {}
    groups = {}
    development = []
    selected = []
    for split, entries in manifest.items():
        require(entries, f"Missing {split} meetings")
        for number, entry in enumerate(entries, 1):
            path = (manifest_path.parent / entry["file"]).resolve(strict=True)
            data, checksum = archive(path)
            group = entry["group"]
            require(isinstance(group, str) and group.strip() and groups.setdefault(group, split) == split,
                    "Related meetings must stay in the same split")
            session = data["sessionId"]
            require(session not in seen, "Session appears more than once")
            seen.add(session)
            speech = " ".join(" ".join(part["text"] for part in data["transcript"]).casefold().split())
            if speech:
                identity = digest(speech.encode())
                require(text_split.setdefault(identity, split) == split, "Same transcript across splits")
            meeting = f"{split}-{number}"
            selected.append({"path": str(path), "hash": checksum, "split": split, "meeting": meeting,
                             "group": group, "incomplete": data["incomplete"]})
            if split == "development":
                development.extend(cases(data, meeting, True))
    require(sum(value == "holdout" for value in groups.values()) >= RUBRIC["minimum_meetings"],
            "Select at least two independent holdout meeting groups")
    baseline, model = development[0]["prompt"], development[0]["request"]["model"]
    require(all(row["prompt"] == baseline and row["request"]["model"] == model for row in development),
            "Use a cohort with one original prompt and model")
    patterns = Counter(link["vote"] for row in development for link in row["feedback"])
    require(patterns, "Development needs at least one vote linked to an Interview card")
    analysis = {"rubric": RUBRIC, "baseline": baseline, "model": model, "cases": development,
                "outcomes": dict(Counter(row["outcome"] for row in development)),
                "vote_counts": {vote: patterns[vote] for vote in VOTES}}
    work.mkdir(mode=0o700)
    save(work / "development.json", analysis)
    save(work / "selection.json", {"meetings": selected, "development": fingerprint(analysis), "rubric": RUBRIC})


def freeze(work, candidate_path, alternative):
    selection = read(work / "selection.json")
    analysis = read(work / "development.json")
    candidate = read(candidate_path)
    instructions = candidate["instructions"]
    version = digest(instructions.encode())
    require(selection["rubric"] == analysis["rubric"] == RUBRIC
            and candidate["parent"] == analysis["baseline"] != version
            and candidate["development"] == fingerprint(analysis) == selection["development"]
            and instructions.strip()
            and all(candidate[key].strip() for key in ("method", "rationale", "source")),
            "Candidate must cite its baseline, development hash, rationale and source version")
    require(re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}", alternative)
            and alternative != analysis["model"], "Choose a distinct model ID")
    # Write the candidate before reading holdout requests. A failed run requires a fresh work directory.
    save(work / "candidate.json", {**candidate, "version": version, "alternative": alternative,
                                   "selection": fingerprint(selection)})
    rows = []
    development_inputs = {fingerprint(context(row["request"])) for row in analysis["cases"]}
    for selected in selection["meetings"]:
        if selected["split"] != "holdout":
            continue
        data, checksum = archive(Path(selected["path"]))
        require(checksum == selected["hash"], "Holdout archive changed after selection")
        for row in cases(data, selected["meeting"], False):
            require(row["prompt"] == candidate["parent"] and row["request"]["model"] == analysis["model"],
                    "Use a cohort with one original prompt and model")
            require(fingerprint(context(row["request"])) not in development_inputs,
                    "Identical input across splits")
            rows.append({**row, "group": selected["group"]})
    jobs = []
    for row in rows:
        for arm, changes in zip(ARMS, ({}, {"instructions": instructions}, {"model": alternative}), strict=True):
            request = {**row["request"], **changes}
            jobs.append({"id": uuid4().hex, "case": row["case"], "group": row["group"], "arm": arm,
                         "request_sha": fingerprint(request), "request": request})
    random.SystemRandom().shuffle(jobs)
    save(work / "key.json", jobs)
    save(work / "requests.json", [
        {key: job[key] for key in ("id", "request_sha", "request")} for job in jobs
    ])


def output_for(job, result):
    require(result["request_sha"] == job["request_sha"], "Result does not match frozen request")
    output = result.get("output")
    if result.get("error") is not None:
        require(output is None, "Failed result cannot also contain output")
        return None
    try:
        validate(output, job["request"]["text"]["format"]["schema"])
    except ValidationError:
        return None
    return output


def replay(work, origin):
    url = httpx.URL(origin)
    require(re.fullmatch(r"http://127\.0\.0\.1:[0-9]+", origin) and url.port,
            "Replay requires an explicit HTTP endpoint on 127.0.0.1")
    require(not (work / "results.json").exists(), "A replay already exists for this work directory")
    target = f"{origin}/v1/responses"
    results = []
    jobs = read(work / "requests.json")
    require(all(job["request_sha"] == fingerprint(job["request"]) for job in jobs), "Frozen request changed")
    with httpx.Client(trust_env=False, follow_redirects=False, timeout=30) as client:
        for job in jobs:
            started = time.monotonic()
            item = {"id": job["id"], "request_sha": job["request_sha"]}
            try:
                response = client.post(target, json=job["request"]).raise_for_status().json()
                require(response["status"] == "completed", "Incomplete model response")
                message, = [part for part in response["output"] if part["type"] == "message"]
                content, = message["content"]
                require(content["type"] == "output_text", "Expected model output text")
                item["actual_model"] = response["model"]
                item["output"] = json.loads(content["text"])
            except (KeyError, TypeError, ValueError, httpx.HTTPError):
                item["error"] = "replay-failed"
            item["duration_ms"] = round((time.monotonic() - started) * 1000)
            results.append(item)
    save(work / "results.json", results)


def blind(work, results_path):
    jobs = read(work / "key.json")
    results = read(results_path)
    by_id = {result["id"]: result for result in results}
    require(len(by_id) == len(results) == len(jobs) and by_id.keys() == {job["id"] for job in jobs},
            "Provide exactly one result for every replay request")
    packet = []
    for job in jobs:
        result = by_id[job["id"]]
        model = result.get("actual_model")
        require(model is None or isinstance(model, str) and re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}", model),
                "Invalid returned model ID")
        duration = result.get("duration_ms")
        require(duration is None or type(duration) is int and duration >= 0, "Invalid replay duration")
        output = output_for(job, result)
        packet.append({"id": job["id"], "context": context(job["request"]), "output": output})
    save(work / "review.json", {"rubric": RUBRIC, "items": packet})
    save(work / "ratings-template.json", {"review": fingerprint(packet), "reviewer": "",
                                         "ratings": [{"id": item["id"], **dict.fromkeys(RUBRIC["checks"])}
                                                     for item in packet if item["output"] is not None]})
    save(work / "execution.json", {job["id"]: {
        key: by_id[job["id"]].get(key) for key in ("actual_model", "duration_ms")
    } for job in jobs})


def report(work, ratings_path):
    jobs = read(work / "key.json")
    selection = read(work / "selection.json")
    candidate = read(work / "candidate.json")
    development = read(work / "development.json")
    packet = read(work / "review.json")
    execution = read(work / "execution.json")
    ratings = read(ratings_path)
    by_id = {rating["id"]: rating for rating in ratings["ratings"]}
    require(packet["rubric"] == selection["rubric"] == RUBRIC
            and candidate["selection"] == fingerprint(selection)
            and candidate["development"] == fingerprint(development)
            and ratings["review"] == fingerprint(packet["items"]) and ratings["reviewer"].strip()
            and len(by_id) == len(ratings["ratings"])
            and by_id.keys() == {item["id"] for item in packet["items"] if item["output"] is not None},
            "Review must cover exactly the valid outputs of this blind packet")
    pairs = {}
    for job, item in zip(jobs, packet["items"], strict=True):
        require(job["id"] == item["id"], "Review order or ID changed")
        valid = item["output"] is not None
        rating = by_id.get(item["id"], {})
        require(not valid or all(type(rating[check]) is bool for check in RUBRIC["checks"]),
                "All review checks require boolean answers")
        passed = valid and not rating["critical"] and all(
            rating[check] for check in RUBRIC["checks"] if check != "critical"
        )
        pairs.setdefault(job["case"], {})[job["arm"]] = {
            "id": job["id"], "format": valid, "passed": passed, "critical": rating.get("critical", False),
            "checks": {check: rating[check] for check in RUBRIC["checks"]} if valid else None,
        }
    stats = {
        arm: {key: sum(arms[arm][key] for arms in pairs.values())
              for key in ("format", "passed", "critical")} for arm in ARMS
    }
    reported_models = {
        arm: sorted({execution[job["id"]]["actual_model"] for job in jobs
                     if job["arm"] == arm and execution[job["id"]]["actual_model"]})
        for arm in ARMS
    }
    fixed_model = (len(reported_models["baseline"]) == 1
                   and reported_models["baseline"] == reported_models["prompt"])
    distinct_models = len(reported_models["model"]) == 1 and reported_models["baseline"] != reported_models["model"]
    comparisons = {}
    for arm in ("prompt", "model"):
        result = [int(arms[arm]["passed"]) - int(arms["baseline"]["passed"]) for arms in pairs.values()]
        regressions = [case for case, arms in pairs.items()
                       if (arms["baseline"]["format"] and not arms[arm]["format"])
                       or (arms[arm]["critical"] and not arms["baseline"]["critical"])]
        comparisons[arm] = {"wins": result.count(1), "ties": result.count(0), "losses": result.count(-1),
                            "new_format_or_critical_regressions": regressions}
    groups = len({job["group"] for job in jobs})
    total = len(pairs)
    prompt = stats["prompt"]
    eligible = (groups >= RUBRIC["minimum_meetings"]
                and fixed_model and distinct_models
                and not any(item["incomplete"] for item in selection["meetings"])
                and 100 * prompt["passed"] >= RUBRIC["minimum_pass_pct"] * total
                and 100 * (prompt["passed"] - stats["baseline"]["passed"]) >= RUBRIC["minimum_prompt_gain_pp"] * total
                and prompt["critical"] <= RUBRIC["maximum_critical"]
                and not comparisons["prompt"]["new_format_or_critical_regressions"])
    save(work / "report.json", {"rubric": RUBRIC, "candidate": candidate["version"], "parent": candidate["parent"],
                               "source": candidate["source"], "development": candidate["development"],
                               "selection": candidate["selection"], "review": ratings["review"],
                               "reviewer": ratings["reviewer"], "cases": total, "meeting_groups": groups,
                               "baseline_model": development["model"], "alternative_model": candidate["alternative"],
                               "reported_models": reported_models, "execution": execution,
                               "stats": stats, "comparisons": comparisons, "pairs": pairs,
                               "quality_gate_passed": eligible, "production_approval": "pending"})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    for function, arguments in ((prepare, ("manifest", "work")), (freeze, ("work", "candidate", "alternative")),
                                (replay, ("work", "origin")),
                                (blind, ("work", "results")), (report, ("work", "ratings"))):
        command = sub.add_parser(function.__name__)
        command.set_defaults(run=function)
        for argument in arguments:
            command.add_argument(argument, type=str if argument in ("alternative", "origin") else Path)
    args = vars(parser.parse_args())
    function = args.pop("run")
    del args["command"]
    guard(lambda: function(*args.values()))


if __name__ == "__main__":
    main()
