import { expect, it } from 'vitest';
import type { MeetingResultsSnapshot } from '../../contracts/meeting/meetingResult';
import type { SpeechSegment } from '../../contracts/meeting/localTranscript';
import {
  MAX_COPY_SEGMENTS,
  MAX_COPY_SPEECH_LENGTH,
  availableCopySections,
  formatSessionCopy,
  parseSessionCopy,
} from '../../contracts/meeting/sessionCopy';
import {
  SUGGESTION_BODY_LIMIT,
  SUGGESTION_SESSION_CARD_LIMIT,
  SUGGESTION_TITLE_LIMIT,
  parseSuggestionContent,
  type SuggestionContent,
} from '../../contracts/meeting/suggestion';
import { SessionCopy } from './SessionCopy';

function speech(seq: number, text: string): SpeechSegment {
  return {
    version: 1,
    sessionId: 'local',
    source: 'mic',
    locale: 'pt-BR',
    type: 'final',
    seq,
    segmentId: `part-${seq}`,
    text,
    startMs: (seq - 1) * 1000,
    endMs: seq * 1000,
    timestampMs: seq * 1000,
  };
}

const card: SuggestionContent = {
  category: 'question',
  groundedIn: 'inference',
  title: 'Prazo',
  body: 'Qual é a data?',
};

function finish(
  copy: SessionCopy,
  results: MeetingResultsSnapshot = { items: [] },
) {
  copy.finish(results);
  const review = copy.snapshot();
  if (review?.phase !== 'review') throw new Error('Missing review');
  return review;
}

it('keeps exactly the first 1,000 finals, tolerates a replay at the cap, and reports the covered interval', () => {
  const copy = new SessionCopy();
  copy.start('local');
  for (let seq = 1; seq <= MAX_COPY_SEGMENTS; seq++)
    copy.receive(speech(seq, `Fala ${seq}.`));
  copy.receive(speech(1, 'Fala 1.'));
  expect(copy.snapshot()).toEqual({
    phase: 'preparing',
    id: 'local',
    incomplete: false,
    hasCards: false,
  });
  copy.receive(speech(MAX_COPY_SEGMENTS + 1, 'Fala fora do limite.'));
  copy.addCard('last', card);
  const review = finish(copy);
  expect(review.incomplete).toBe(true);
  expect(review.transcript).toHaveLength(MAX_COPY_SEGMENTS);
  expect(review.transcript.at(-1)?.text).toBe('Fala 1000.');
  expect(review.suggestions).toEqual([card]);
  const markdown = formatSessionCopy(
    review,
    availableCopySections(review),
    'markdown',
  );
  expect(markdown).toContain('Cópia incompleta.');
  expect(markdown).toContain('Intervalo das falas incluídas: 0:00–16:40.');
});

it('enforces the UTF-16 ceiling independently of the number of finals, without cutting a final in half', () => {
  const copy = new SessionCopy();
  copy.start('local');
  const text = '🎙️\n'.repeat(1000);
  const count = MAX_COPY_SPEECH_LENGTH / text.length;
  expect(Number.isInteger(count)).toBe(true);
  for (let seq = 1; seq <= count; seq++) copy.receive(speech(seq, text));
  expect(copy.snapshot()?.incomplete).toBe(false);
  copy.receive(speech(count + 1, 'Extra'));
  const review = finish(copy);
  expect(review.incomplete).toBe(true);
  expect(review.transcript).toHaveLength(count);
  expect(review.transcript.at(-1)?.text).toBe(text);
  expect(parseSessionCopy(review)?.phase).toBe('review');
});

it('keeps the full card budget readable over IPC even for multiline citations and labels overflow', () => {
  const copy = new SessionCopy();
  copy.start('local');
  const multiline = (length: number) => 'x'.padEnd(length, '\n');
  const largest = parseSuggestionContent({
    ...card,
    title: multiline(SUGGESTION_TITLE_LIMIT),
    body: multiline(SUGGESTION_BODY_LIMIT),
    citation: {
      title: multiline(200),
      excerpt: multiline(500),
      url: 'https://example.invalid'.padEnd(2048, '\n'),
      startMs: Number.MAX_SAFE_INTEGER,
    },
  });
  if (!largest) throw new Error('Invalid card fixture');
  for (let i = 0; i < SUGGESTION_SESSION_CARD_LIMIT; i++)
    copy.addCard(`suggestion-${i}`, largest);
  expect(copy.snapshot()?.incomplete).toBe(false);
  copy.addCard('overflow', card);
  const review = finish(copy);
  expect(review.incomplete).toBe(true);
  expect(review.suggestions).toHaveLength(SUGGESTION_SESSION_CARD_LIMIT);
  expect(review.suggestions).not.toContainEqual(card);
  expect(parseSessionCopy(review)?.phase).toBe('review');
});

it('keeps Markdown, HTML and citation links inside literal blocks across every input line ending', () => {
  const copy = new SessionCopy();
  copy.start('local');
  const image = '![imagem](https://example.invalid/image)';
  const html = '<img src="https://example.invalid/html">';
  const url = 'https://example.invalid/citation';
  const fence = '```';
  copy.receive(speech(1, `${fence}\r\n\r\n${image}\r${html}`));
  copy.addCard('card', {
    ...card,
    title: `Prazo\n${image}`,
    body: html,
    citation: {
      title: `Fonte\r${fence}`,
      excerpt: `Trecho\r\n${image}`,
      url,
      startMs: 0,
    },
  });
  const review = finish(copy);
  const markdown = formatSessionCopy(
    review,
    availableCopySections(review),
    'markdown',
  );
  expect(markdown).toContain(
    `    [0:00–0:01] Microfone\n    ${fence}\n    \n    ${image}\n    ${html}`,
  );
  for (const line of markdown.split('\n')) {
    if ([image, html, fence, url].some((input) => line.includes(input)))
      expect(line.startsWith('    ')).toBe(true);
  }
  const selection = availableCopySections(review);
  expect(
    formatSessionCopy(review, { ...selection, transcript: false }, 'markdown'),
  ).not.toContain('Microfone');
  expect(
    formatSessionCopy(review, { ...selection, evidence: false }, 'markdown'),
  ).not.toContain(url);
});

it('preserves the system final for either arrival order and forgets microphone echoes at the next start', () => {
  const copy = new SessionCopy();
  const mic = speech(1, 'A revisão do prazo acontece amanhã.');
  const system = { ...mic, source: 'system' as const };
  for (const events of [[mic, system], [system, mic], [mic]]) {
    copy.start('local');
    events.forEach((event) => copy.receive(event));
    const { transcript } = finish(copy);
    expect(transcript).toHaveLength(1);
    expect(transcript[0]).toMatchObject({
      text: mic.text,
      source: events.length === 2 ? 'system' : 'mic',
    });
  }
});

it('drops a result supported by a late microphone echo and keeps the same segment ID on the system channel', () => {
  const copy = new SessionCopy();
  copy.start('local');
  const mic = speech(1, 'O prazo final será confirmado amanhã.');
  copy.receive(mic);
  for (let seq = 2; seq <= 300; seq++) copy.receive(speech(seq, 'Outra fala.'));
  copy.receive({ ...mic, source: 'system', timestampMs: 301_000 });
  const evidence = {
    source: mic.source,
    segmentId: mic.segmentId,
    startMs: mic.startMs,
    endMs: mic.endMs,
    text: mic.text,
    truncated: false,
  };
  const item = {
    key: 'prazo',
    kind: 'action',
    revision: 2,
    reviewStatus: 'confirmed',
    text: 'Revisar o prazo.',
    groundedIn: 'meeting',
    evidence: [evidence],
  } as const;
  const items: MeetingResultsSnapshot['items'] = [
    { ...item, evidence: [evidence] },
    {
      ...item,
      key: 'prazo-do-sistema',
      evidence: [{ ...evidence, source: 'system' }],
    },
    {
      ...item,
      key: 'topico',
      kind: 'topic',
      reviewStatus: 'pending',
      evidence: [{ ...evidence, source: 'system' }],
    },
  ];
  expect(finish(copy, { items }).results.items).toEqual([items[1]]);
});
