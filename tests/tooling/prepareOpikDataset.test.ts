// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { prepareOpikDataset } from '../../scripts/prepare-opik-dataset.mts';

it('keeps both T090 text conditions for each T089 checkpoint in development', () => {
  const rows = prepareOpikDataset('development');
  expect(rows).toHaveLength(12);
  expect(new Set(rows.map((row) => row.case_id)).size).toBe(12);
  expect(new Set(rows.map((row) => row.meeting_id))).toEqual(
    new Set(['t089-it-interview-v1']),
  );
  for (const condition of ['reference', 'apple-stt']) {
    const subset = rows.filter((row) => row.condition === condition);
    expect(subset).toHaveLength(6);
    expect(
      subset.filter((row) => row.expected.action === 'abstain'),
    ).toHaveLength(2);
    expect(subset.map((row) => row.input.context.recent.length)).toEqual([
      1, 2, 4, 7, 9, 10,
    ]);
  }
  for (const row of rows) {
    expect(row.provenance).toEqual({
      context: 't090-it-interview-eval-v1',
      label: 't089-it-interview-v1',
      label_kind: 'synthetic-answer-key',
    });
    expect(
      row.input.context.recent.every(({ endMs }) => endMs <= row.at_ms),
    ).toBe(true);
    expect(Object.keys(row.input).sort()).toEqual([
      'context',
      'language',
      'meetingProfile',
    ]);
  }
});

it('reserves a separate meeting and uses only its prefix for the repetition case', () => {
  const developmentMeetings = new Set(
    prepareOpikDataset('development').map((row) => row.meeting_id),
  );
  const rows = prepareOpikDataset('holdout');
  expect(rows.every((row) => !developmentMeetings.has(row.meeting_id))).toBe(
    true,
  );
  expect(rows.map((row) => row.expected.action)).toEqual([
    'assist',
    'abstain',
    'assist',
  ]);
  const repeated = rows[1];
  expect(repeated?.expected.reason).toContain('repita');
  expect(repeated?.input.context.recent.map(({ source }) => source)).toEqual([
    'system',
    'mic',
  ]);
  expect(
    repeated?.input.context.recent.every(
      ({ text }) => !text.includes('concorrentes'),
    ),
  ).toBe(true);
});

it.each(['development', 'holdout'] as const)(
  'captures each dispatched %s Responses body without its answer key',
  (split) => {
    const cli = fileURLToPath(
      new URL('../../scripts/prepare-opik-requests.mts', import.meta.url),
    );
    const stdout = execFileSync(process.execPath, [cli, split], {
      encoding: 'utf8',
    });
    const requests = JSON.parse(stdout) as Array<{
      case_id: string;
      request: {
        instructions: string;
        input: [{ content: [{ text: string }] }];
      };
    }>;
    const rows = prepareOpikDataset(split);
    expect(requests.map(({ case_id }) => case_id)).toEqual(
      rows.map((row) => row.case_id),
    );
    expect(stdout).not.toMatch(
      /synthetic-key|Authorization|synthetic-answer-key/,
    );
    requests.forEach(({ request }, index) => {
      expect(request).toMatchObject({
        model: 'gpt-5.4-mini',
        store: false,
        stream: false,
        max_output_tokens: 512,
        text: { format: { type: 'json_schema', strict: true } },
      });
      expect(request.instructions).toContain('Requested language: pt-BR.');
      const input = JSON.parse(request.input[0].content[0].text) as {
        recent: Array<{ text: string }>;
      };
      expect(Object.keys(input).sort()).toEqual([
        'existingResults',
        'meetingProfile',
        'recent',
        'summary',
      ]);
      expect(input.recent.map(({ text }) => text)).toEqual(
        rows[index]?.input.context.recent.map(({ text }) => text),
      );
    });
  },
);
