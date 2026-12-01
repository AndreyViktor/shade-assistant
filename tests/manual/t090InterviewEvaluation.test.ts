// @vitest-environment node
import { randomInt } from 'node:crypto';
import { chmod, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { parseEnv } from 'node:util';
import { expect, it } from 'vitest';
import {
  parseEvaluationCorpus,
  type EvaluationCorpus,
} from '../../scripts/evaluate-suggestions.mts';
import { OpenAISuggestionProvider } from '../../src/infrastructure/ai/OpenAISuggestionProvider';
import { writePrivateFile } from '../../src/infrastructure/settings/privateFile';
import type { MeetingContext } from '../../src/core/meeting/ContextManager';
import type { SuggestionContent } from '../../src/contracts/meeting/suggestion';

const enabled = process.env['MEETING_COPILOT_T090_AUTHORIZED_EVAL'] === '1';
const MAX_COST_USD = 0.1;
// The first incomplete request matched the later greeting/reference prompt:
// 1,589 input tokens plus its 128-token output cap is at most $0.001768.
const PRIOR_ATTEMPT_RESERVE_USD = 0.001768;
const MAX_OUTPUT_TOKENS = 512;
const MAX_SUGGESTIONS = 12;
const MODEL = 'gpt-5.4-mini';
const PRICING = { inputPerMillion: 0.75, outputPerMillion: 4.5 };
const PRICING_AS_OF = '2026-11-30';
const PRICING_SOURCE = 'https://developers.openai.com/api/docs/pricing';

type Usage = { inputTokens: number; outputTokens: number };
type RawTurn = {
  caseId: string;
  turnId: string;
  dispatchedAtMs: number;
  completedAtMs: number;
  inputTokens: number;
  outputTokens: number;
  suggestions: SuggestionContent[];
};

function usageFromPayload(value: unknown): Usage {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('usage' in value) ||
    typeof value.usage !== 'object' ||
    value.usage === null ||
    !('input_tokens' in value.usage) ||
    !('output_tokens' in value.usage) ||
    !Number.isSafeInteger(value.usage.input_tokens) ||
    !Number.isSafeInteger(value.usage.output_tokens) ||
    (value.usage.input_tokens as number) < 0 ||
    (value.usage.output_tokens as number) < 0
  )
    throw new Error('Authorized response did not include bounded token usage');
  return {
    inputTokens: value.usage.input_tokens as number,
    outputTokens: value.usage.output_tokens as number,
  };
}

function cost(usage: Usage): number {
  return (
    (usage.inputTokens * PRICING.inputPerMillion +
      usage.outputTokens * PRICING.outputPerMillion) /
    1_000_000
  );
}

function contextFor(
  turn: EvaluationCorpus['cases'][number]['turns'][number],
  caseId: string,
): MeetingContext {
  return {
    recent: turn.context.recent.map((segment, index) => ({
      version: 1,
      sessionId: `t090-${caseId}`,
      source: segment.source,
      locale: segment.locale,
      seq: index + 1,
      timestampMs: segment.endMs,
      type: 'final',
      segmentId: `${caseId}-segment-${index + 1}`,
      startMs: segment.startMs,
      endMs: segment.endMs,
      text: segment.text,
    })),
    summary: [],
  };
}

async function loadKey(): Promise<string> {
  const contents = await readFile(resolve('.env'), 'utf8');
  const key = parseEnv(contents).OPENAI_API_KEY;
  if (typeof key !== 'string' || key.length < 20 || /\s/.test(key))
    throw new Error('Authorized development credential is unavailable');
  return key;
}

function constrainedRequest(init: RequestInit | undefined): RequestInit {
  if (typeof init?.body !== 'string')
    throw new Error('Authorized request body is unavailable');
  const body = JSON.parse(init.body) as {
    max_output_tokens: number;
    text: {
      format: {
        schema: { properties: { suggestions: { maxItems: number } } };
      };
    };
  };
  body.max_output_tokens = MAX_OUTPUT_TOKENS;
  body.text.format.schema.properties.suggestions.maxItems = 1;
  return { ...init, body: JSON.stringify(body) };
}

function shuffle<T>(values: T[]): T[] {
  const shuffled = [...values];
  for (let index = shuffled.length - 1; index > 0; index--) {
    const other = randomInt(index + 1);
    const current = shuffled[index];
    const target = shuffled[other];
    if (current === undefined || target === undefined)
      throw new Error('Unable to shuffle blind review packets');
    shuffled[index] = target;
    shuffled[other] = current;
  }
  return shuffled;
}

it.skipIf(!enabled)(
  'compares interview suggestions from reference and local Apple STT within the authorized cap',
  async () => {
    const corpus = parseEvaluationCorpus(
      JSON.parse(
        await readFile(
          resolve(
            'tests/fixtures/suggestion-evaluation/it-interview-eval-v1.json',
          ),
          'utf8',
        ),
      ) as unknown,
    );
    const key = await loadKey();
    const outputDirectory = await mkdtemp(
      join(tmpdir(), 'meeting-copilot-t090-'),
    );
    await chmod(outputDirectory, 0o700);
    const rawTurns: RawTurn[] = [];
    const blindPackets: Array<{
      reviewId: string;
      checkpointId: string;
      suggestions: SuggestionContent[];
    }> = [];
    const conditionKey: Array<{
      reviewId: string;
      checkpointId: string;
      inputCondition: 'reference' | 'apple-stt';
    }> = [];
    let accumulatedCost = 0;
    let suggestionCount = 0;

    for (const corpusCase of corpus.cases) {
      for (const turn of corpusCase.turns) {
        const usageCapture: { promise?: Promise<Usage> } = {};
        const budgetedFetch: typeof fetch = async (input, init) => {
          const constrained = constrainedRequest(init);
          const body = constrained.body as string;
          const worstNext = cost({
            inputTokens: Math.ceil(Buffer.byteLength(body) / 2) + 32,
            outputTokens: MAX_OUTPUT_TOKENS,
          });
          if (
            accumulatedCost + PRIOR_ATTEMPT_RESERVE_USD + worstNext >
            MAX_COST_USD
          )
            throw new Error('T090 cost cap would be exceeded');
          const response = await fetch(input, constrained);
          usageCapture.promise = response
            .clone()
            .json()
            .then((payload: unknown) => usageFromPayload(payload));
          return response;
        };
        const provider = new OpenAISuggestionProvider({
          model: MODEL,
          getApiKey: () => Promise.resolve(key),
          isAuthorized: () => true,
          fetch: budgetedFetch,
          timeoutMs: 60_000,
          maxOutputTokens: MAX_OUTPUT_TOKENS,
        });
        const started = performance.now();
        const result = await provider.generate({
          context: contextFor(turn, corpusCase.id),
          language: 'pt-BR',
          meetingProfile: 'interview',
          signal: new AbortController().signal,
        });
        const elapsedMs = Math.max(1, Math.round(performance.now() - started));
        if (!usageCapture.promise)
          throw new Error('T090 response did not expose token usage');
        const usage = await usageCapture.promise;
        accumulatedCost += cost(usage);
        if (accumulatedCost + PRIOR_ATTEMPT_RESERVE_USD > MAX_COST_USD)
          throw new Error('T090 cost cap was exceeded');
        if (!result.ok) {
          await writePrivateFile(
            join(outputDirectory, 'incomplete-attempt-spend.json'),
            `${JSON.stringify(
              {
                model: MODEL,
                failedTurn: `${corpusCase.id}.${turn.id}`,
                failure: result.code,
                inputTokens: usage.inputTokens,
                outputTokens: usage.outputTokens,
                measuredCostUsd: Number(accumulatedCost.toFixed(6)),
                priorAttemptReserveUsd: PRIOR_ATTEMPT_RESERVE_USD,
                totalReservedUsd: Number(
                  (accumulatedCost + PRIOR_ATTEMPT_RESERVE_USD).toFixed(6),
                ),
              },
              null,
              2,
            )}\n`,
          );
          process.stdout.write(
            `${JSON.stringify({
              incompleteAuthorizedEvaluation: true,
              outputDirectory,
              failedTurn: `${corpusCase.id}.${turn.id}`,
              measuredCostUsd: Number(accumulatedCost.toFixed(6)),
              priorAttemptReserveUsd: PRIOR_ATTEMPT_RESERVE_USD,
              totalReservedUsd: Number(
                (accumulatedCost + PRIOR_ATTEMPT_RESERVE_USD).toFixed(6),
              ),
            })}\n`,
          );
          throw new Error(`T090 authorized request failed: ${result.code}`);
        }
        suggestionCount += result.suggestions.length;
        if (suggestionCount > MAX_SUGGESTIONS)
          throw new Error('T090 suggestion cap was exceeded');

        rawTurns.push({
          caseId: corpusCase.id,
          turnId: turn.id,
          dispatchedAtMs: turn.atMs,
          completedAtMs: turn.atMs + elapsedMs,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          suggestions: result.suggestions,
        });
        const reviewId = `review-${randomInt(1_000_000_000)}`;
        blindPackets.push({
          reviewId,
          checkpointId: corpusCase.id,
          suggestions: result.suggestions,
        });
        conditionKey.push({
          reviewId,
          checkpointId: corpusCase.id,
          inputCondition: turn.id as 'reference' | 'apple-stt',
        });
      }
    }
    expect(rawTurns).toHaveLength(12);
    expect(new Set(conditionKey.map(({ reviewId }) => reviewId)).size).toBe(12);
    await writePrivateFile(
      join(outputDirectory, 'raw-suggestions.json'),
      `${JSON.stringify(
        {
          corpusId: corpus.id,
          model: MODEL,
          profile: 'interview',
          pricing: {
            inputPerMillion: PRICING.inputPerMillion,
            outputPerMillion: PRICING.outputPerMillion,
            asOf: PRICING_AS_OF,
            source: PRICING_SOURCE,
          },
          accumulatedCostUsd: Number(accumulatedCost.toFixed(6)),
          priorAttemptReserveUsd: PRIOR_ATTEMPT_RESERVE_USD,
          totalCostUpperBoundUsd: Number(
            (accumulatedCost + PRIOR_ATTEMPT_RESERVE_USD).toFixed(6),
          ),
          turns: rawTurns,
        },
        null,
        2,
      )}\n`,
    );
    await writePrivateFile(
      join(outputDirectory, 'blind-review.json'),
      `${JSON.stringify(
        {
          instructions:
            'Score each card against the fixed T089 reference and rubric; source condition is hidden.',
          packets: shuffle(blindPackets),
        },
        null,
        2,
      )}\n`,
    );
    await writePrivateFile(
      join(outputDirectory, 'condition-key.json'),
      `${JSON.stringify(shuffle(conditionKey), null, 2)}\n`,
    );
    process.stdout.write(
      `${JSON.stringify({
        authorizedEvaluation: true,
        outputDirectory,
        calls: rawTurns.length,
        suggestions: suggestionCount,
        accumulatedCostUsd: Number(accumulatedCost.toFixed(6)),
        inputTokens: rawTurns.reduce(
          (total, item) => total + item.inputTokens,
          0,
        ),
        outputTokens: rawTurns.reduce(
          (total, item) => total + item.outputTokens,
          0,
        ),
      })}\n`,
    );
  },
  300_000,
);
