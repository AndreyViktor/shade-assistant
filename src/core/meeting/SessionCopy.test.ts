import { expect, it } from 'vitest';
import type { SpeechSegment } from '../../contracts/meeting/localTranscript';
import {
  MAX_COPY_SEGMENTS,
  MAX_COPY_SPEECH_LENGTH,
  formatCopyMarkdown,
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

function finish(copy: SessionCopy) {
  copy.finish();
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
  expect(review.range).toBe('0:00–16:40');
  expect(review.transcript.match(/Microfone/g)).toHaveLength(MAX_COPY_SEGMENTS);
  expect(review.transcript).toContain('Fala 1000.');
  expect(review.transcript).not.toContain('fora do limite');
  expect(review.suggestions).toContain(card.body);
  const markdown = formatCopyMarkdown(review, {
    transcript: true,
    suggestions: false,
  });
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
  expect(review.transcript.match(/Microfone/g)).toHaveLength(count);
  expect(review.transcript).not.toContain('Extra');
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
  expect(review.suggestions.match(/Pergunta ·/g)).toHaveLength(
    SUGGESTION_SESSION_CARD_LIMIT,
  );
  expect(review.suggestions).not.toContain(card.body);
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
  expect(review.transcript).toBe(
    `    [0:00–0:01] Microfone\n    ${fence}\n    \n    ${image}\n    ${html}`,
  );
  expect(review.suggestions).toBe(
    `    Pergunta · Prazo\n    ${image}\n    ${html}\n    Hipótese / sugestão a confirmar\n    Fala (0:00): Trecho\n    ${image}\n    Fonte: Fonte\n    ${fence}\n    ${url}`,
  );
  expect(
    formatCopyMarkdown(review, { transcript: false, suggestions: true }),
  ).not.toContain('Microfone');
  expect(
    formatCopyMarkdown(review, { transcript: true, suggestions: false }),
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
    expect(transcript.match(/A revisão/g)).toHaveLength(1);
    expect(transcript).toContain(
      events.length === 2 ? 'Áudio do sistema' : 'Microfone',
    );
  }
});
