import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';
import type { MeetingContext } from '../src/core/meeting/ContextManager.ts';
import type * as ProviderModule from '../src/infrastructure/ai/OpenAISuggestionProvider.ts';
import { prepareOpikDataset } from './prepare-opik-dataset.mts';

const split = process.argv[2];
if (
  process.argv.length !== 3 ||
  (split !== 'development' && split !== 'holdout')
)
  throw new Error(
    'Usage: node scripts/prepare-opik-requests.mts development|holdout',
  );

const {
  module: { OpenAISuggestionProvider },
} = await runnerImport<typeof ProviderModule>(
  fileURLToPath(
    new URL(
      '../src/infrastructure/ai/OpenAISuggestionProvider.ts',
      import.meta.url,
    ),
  ),
  { envDir: false },
);

const requests: Array<{ case_id: string; request: unknown }> = [];
for (const row of prepareOpikDataset(split)) {
  const recent: MeetingContext['recent'] = row.input.context.recent.map(
    (segment, index) => {
      const { locale, source } = segment;
      if (locale !== 'pt-BR' || (source !== 'mic' && source !== 'system'))
        throw new Error(`Invalid interview segment for ${row.case_id}`);
      return {
        ...segment,
        locale,
        source,
        type: 'final',
        version: 1,
        seq: index + 1,
        sessionId: row.meeting_id,
        segmentId: `segment-${index + 1}`,
        timestampMs: segment.endMs,
      };
    },
  );
  const provider = new OpenAISuggestionProvider({
    model: 'gpt-5.4-mini',
    maxOutputTokens: 512,
    isAuthorized: () => true,
    getApiKey: () => Promise.resolve('synthetic-key'),
    fetch: (url, init) => {
      if (
        url !== 'https://api.openai.com/v1/responses' ||
        typeof init?.body !== 'string'
      )
        throw new Error('Unexpected provider dispatch');
      requests.push({
        case_id: row.case_id,
        request: JSON.parse(init.body) as unknown,
      });
      return Promise.resolve(
        Response.json({
          status: 'completed',
          output: [
            {
              type: 'message',
              role: 'assistant',
              status: 'completed',
              content: [
                {
                  type: 'output_text',
                  text: '{"suggestions":[],"resultUpdates":[]}',
                },
              ],
            },
          ],
        }),
      );
    },
  });
  const result = await provider.generate({
    context: { recent, summary: row.input.context.summary },
    signal: new AbortController().signal,
    language: row.input.language,
    meetingProfile: row.input.meetingProfile,
  });
  if (!result.ok || requests.at(-1)?.case_id !== row.case_id)
    throw new Error(`Synthetic dispatch failed for ${row.case_id}`);
}
process.stdout.write(`${JSON.stringify(requests, null, 2)}\n`);
