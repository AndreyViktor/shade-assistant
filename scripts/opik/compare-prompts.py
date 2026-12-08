"""One capped MetaPromptOptimizer trial on synthetic Interview fixtures."""

import json
import os
import subprocess
import sys
from contextlib import ExitStack
from importlib import import_module
from pathlib import Path
from threading import Lock
from unittest.mock import patch
from uuid import UUID

import httpx
from dotenv import dotenv_values
from openai import OpenAI

from opik import Opik
from opik_optimizer import ChatPrompt, MetaPromptOptimizer

poc = import_module("check-synthetic")
ROOT = Path(__file__).resolve().parents[2]
MODEL = "gpt-5.4-mini-2026-03-17"
LIMIT = 100_000_000  # USD in billionths. Input $0.75/M, output $4.50/M.


class Budget:
    def __init__(self, key):
        self.key = key
        self.reserved = int(os.environ.get("T094_PRIOR_RESERVE_NANODOLLARS", "0"))
        if not 0 <= self.reserved <= LIMIT:
            raise ValueError("Invalid prior reservation")
        self.measured = self.calls = 0
        self.lock = Lock()

    def prepare(self, request):
        if (request.url.scheme, request.url.host, request.url.port) == ("http", "127.0.0.1", 15173):
            return False
        if (
            request.url.scheme != "https"
            or request.url.host != "api.openai.com"
            or request.url.port not in (None, 443)
            or request.method != "POST"
            or request.url.path not in ("/v1/responses", "/v1/chat/completions")
        ):
            raise RuntimeError("Unexpected request destination")
        body = json.loads(request.content)
        output = body.get("max_output_tokens", body.get("max_completion_tokens", body.get("max_tokens")))
        if (
            body.get("model") != MODEL or body.get("tools") or body.get("stream")
            or body.get("n", 1) != 1 or body.get("service_tier") not in (None, "default")
            or type(output) is not int or not 0 < output <= 1500
        ):
            raise RuntimeError("Unexpected paid request parameters")
        if body.get("store") is not False:
            body["store"] = False
            payload = json.dumps(body, ensure_ascii=False).encode()
            request.stream = httpx.ByteStream(payload)
            request._content = payload
            request.headers["content-length"] = str(len(payload))
        # Byte count exceeds text token count. Add room for API role/schema framing.
        reserve = (len(request.content) + 2048) * 750 + output * 4500
        with self.lock:
            if self.calls >= 12 or self.reserved + reserve > LIMIT:
                raise RuntimeError("T094 request would exceed authorized budget")
            self.calls += 1
            self.reserved += reserve
        request.headers["authorization"] = "Bearer " + self.key
        return True

    def record(self, response):
        if response.is_success:
            usage = response.json()["usage"]
            input_count = usage.get("input_tokens", usage.get("prompt_tokens"))
            output_count = usage.get("output_tokens", usage.get("completion_tokens"))
            with self.lock:
                self.measured += input_count * 750 + output_count * 4500

    def install(self, stack):
        original_send = httpx.Client.send
        original_async = httpx.AsyncClient.send

        def send(client, request, **kwargs):
            paid = self.prepare(request)
            try:
                response = original_send(client, request, **dict(kwargs, follow_redirects=False))
                if paid:
                    response.read()
                    self.record(response)
                return response
            finally:
                if paid:
                    del request.headers["authorization"]

        async def send_async(client, request, **kwargs):
            paid = self.prepare(request)
            try:
                response = await original_async(client, request, **dict(kwargs, follow_redirects=False))
                if paid:
                    await response.aread()
                    self.record(response)
                return response
            finally:
                if paid:
                    del request.headers["authorization"]

        stack.enter_context(patch.object(httpx.Client, "send", send))
        stack.enter_context(patch.object(httpx.AsyncClient, "send", send_async))
        stack.callback(lambda: print(json.dumps({
            "paid_attempts": self.calls,
            "reserved_usd": self.reserved / 1e9,
            "token_cost_usd": self.measured / 1e9,
        }), flush=True))


def cases(split):
    rows = {row["case_id"]: row for row in poc.fixtures(split)}
    cli = ROOT / "scripts/prepare-opik-requests.mts"
    for item in json.loads(subprocess.check_output(["node", str(cli), split], timeout=30)):
        yield rows[item["case_id"]], item["request"]


def action_match(dataset_item, llm_output):
    """Check assist vs abstain and basic JSON format."""
    try:
        parsed = json.loads(llm_output)
        suggestions = parsed["suggestions"]
        if not isinstance(suggestions, list):
            return 0.0
        return float(bool(suggestions) == (dataset_item["expected"] == "assist"))
    except (KeyError, TypeError, ValueError):
        return 0.0


def system_messages(value):
    if isinstance(value, dict):
        if value.get("role") == "system" and isinstance(value.get("content"), str):
            yield value["content"]
        for child in value.values():
            yield from system_messages(child)
    elif isinstance(value, list):
        for child in value:
            yield from system_messages(child)


def compare_holdout(stack, holdout, original, candidate):
    api = stack.enter_context(OpenAI(
        api_key="synthetic-placeholder", base_url="https://api.openai.com/v1",
        max_retries=0, timeout=25, http_client=httpx.Client(trust_env=False),
    ))
    for row, request in holdout:
        scores = {}
        for name, instructions in (("baseline", original), ("candidate", original + "\n\n" + candidate)):
            answer = api.responses.create(**dict(request, model=MODEL, instructions=instructions))
            scores[name] = action_match({"expected": row["expected"]["action"]}, answer.output_text)
        print(json.dumps({"case_id": row["case_id"], **scores}), flush=True)


def main():
    args = sys.argv[1:]
    if args != ["--paid"] and not (len(args) == 3 and args[:2] == ["--paid", "--reuse-trial"]):
        raise SystemExit("Usage: compare-prompts.py --paid [--reuse-trial EXPERIMENT_UUID]")
    key = os.environ.get("OPENAI_API_KEY") or dotenv_values(ROOT / ".env").get("OPENAI_API_KEY")
    if not key:
        raise RuntimeError("OpenAI credential unavailable")
    dev = [(row, body) for row, body in cases("development") if row["condition"] == "reference"]
    holdout = list(cases("holdout"))[:1]
    original = dev[0][1]["instructions"]
    seed = (
        "Decida se uma sugestão seria útil neste ponto da entrevista. "
        "Responda em JSON com uma lista suggestions vazia para abster-se "
        "ou um cartão curto baseado apenas na conversa."
    )
    project = f"t094-optimizer-{poc.uuid7()}"
    with ExitStack() as stack:
        Budget(key).install(stack)
        stack.enter_context(patch.dict(os.environ, {
            "OPIK_URL_OVERRIDE": "http://127.0.0.1:15173/",
            "OPIK_PROJECT_NAME": project,
            "OPENAI_API_KEY": "synthetic-placeholder",
            "LITELLM_LOCAL_MODEL_COST_MAP": "True",
            "LITELLM_TELEMETRY": "False",
        }))
        local = stack.enter_context(httpx.Client(base_url=poc.API, trust_env=False, timeout=10))
        if len(args) == 3:
            trial_id = UUID(args[2])
            experiment = local.get(f"experiments/{trial_id}").raise_for_status().json()
            metadata = experiment["metadata"]
            if not metadata["project_name"].startswith("t094-optimizer-"):
                raise RuntimeError("Only reuse trials from the synthetic T094 optimizer")
            candidate, = system_messages(metadata["configuration"]["prompt"])
            compare_holdout(stack, holdout, original, candidate)
            return
        local.post("projects", json={"name": project, "visibility": "private"}).raise_for_status()
        project_id = local.post("projects/retrieve", json={"name": project}).raise_for_status().json()["id"]
        stack.callback(poc.delete_created, local, f"projects/{project_id}")
        dataset = Opik().get_or_create_dataset(name=project, project_name=project)
        stack.callback(poc.delete_created, local, f"datasets/{dataset.id}")
        training = [next(pair for pair in dev if pair[0]["expected"]["action"] == action)
                    for action in ("assist", "abstain")]
        dataset.insert([
            {"conversation": body["input"][0]["content"][0]["text"], "expected": row["expected"]["action"]}
            for row, body in training
        ])
        params = {"max_completion_tokens": 512, "response_format": {"type": "json_object"}, "num_retries": 0}
        prompt = ChatPrompt(
            system=seed, user="Responda em JSON. Conversa: {conversation}", model=f"openai/{MODEL}", model_parameters=params,
        )
        optimizer = MetaPromptOptimizer(
            model=f"openai/{MODEL}", model_parameters={"max_completion_tokens": 800},
            prompts_per_round=1, n_threads=1, use_hall_of_fame=False,
            enable_context=False, skip_perfect_score=False, verbose=0,
        )
        result = optimizer.optimize_prompt(
            prompt=prompt, dataset=dataset, metric=action_match, project_name=project,
            n_samples=1, max_trials=2, allow_tool_use=False,
        )
        chosen = next(system_messages(result.prompt.get_messages()))
        candidate = chosen if chosen != seed else next(
            (message for round_ in result.history for trial in round_.get("trials", [])
             for message in system_messages(trial.get("candidate")) if message != seed), None
        )
        print(json.dumps({
            "optimization_id": result.optimization_id,
            "trials": result.details.get("trials_completed"),
            "baseline_train": result.initial_score,
            "optimizer_train": result.score,
            "candidate_generated": candidate is not None,
        }), flush=True)
        if candidate is None:
            raise RuntimeError("No distinct candidate generated for the holdout")
        compare_holdout(stack, holdout, original, candidate)


if __name__ == "__main__":
    main()
