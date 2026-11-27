import { describe, expect, it } from 'vitest';
import { MAX_TRANSCRIPT_LENGTH } from '../native/protocol';
import type { MeetingResultItem } from './meetingResult';
import {
  availableCopySections,
  formatSessionCopy,
  MAX_COPY_SEGMENTS,
  MAX_COPY_SPEECH_LENGTH,
  parseSessionCopy,
  type CopyFormat,
  type CopySelection,
  type SessionCopyReview,
} from './sessionCopy';
import { SUGGESTION_SESSION_CARD_LIMIT } from './suggestion';

const speech = {
  segmentId: 'part-1',
  source: 'mic' as const,
  startMs: 2_000,
  endMs: 4_000,
  text: 'Fala exclusiva da conversa.',
};
const citation = {
  url: 'https://example.invalid/fonte',
  title: 'Fonte do cartão',
  startMs: 2_000,
  excerpt: 'Trecho citado pelo cartão.',
};
const card = {
  category: 'answer' as const,
  groundedIn: 'inference' as const,
  title: 'Título exclusivo do cartão.',
  body: 'Corpo do cartão.',
  citation,
};

function result(kind: MeetingResultItem['kind']): MeetingResultItem {
  return {
    key: kind,
    kind,
    text: `Proposta ${kind}`,
    groundedIn: kind === 'decision' ? 'meeting' : 'inference',
    revision: kind === 'action' ? 5 : 1,
    reviewStatus:
      kind === 'action'
        ? 'corrected'
        : kind === 'decision'
          ? 'confirmed'
          : 'pending',
    ...(kind === 'action' && { correctedText: 'Correção manual' }),
    evidence: [
      { ...speech, text: `Evidência ${kind}`, truncated: kind === 'question' },
    ],
  };
}
const review: SessionCopyReview = {
  id: 'local',
  phase: 'review',
  incomplete: true,
  transcript: [speech],
  suggestions: [card],
  results: {
    items: [
      result('decision'),
      result('action'),
      result('question'),
      result('risk'),
    ],
  },
};
const none: CopySelection = {
  transcript: false,
  suggestions: false,
  decisions: false,
  actions: false,
  questions: false,
  risks: false,
  evidence: false,
};
const formats: CopyFormat[] = ['markdown', 'text', 'json'];

describe('final session copy at the IPC boundary', () => {
  it('accepts supported review data and distinguishes source-scoped segment IDs', () => {
    const copy = {
      ...review,
      transcript: [speech, { ...speech, source: 'system' }],
    };
    expect(parseSessionCopy(copy)).toEqual(copy);
    expect(availableCopySections(review)).toEqual({
      transcript: true,
      suggestions: true,
      decisions: true,
      actions: true,
      questions: true,
      risks: true,
      evidence: true,
    });
    expect(
      availableCopySections({
        ...review,
        suggestions: [],
        results: { items: [] },
      }),
    ).toEqual({ ...none, transcript: true });
    expect(
      availableCopySections({
        ...review,
        suggestions: [card],
        results: { items: [] },
      }).evidence,
    ).toBe(true);
  });

  it('rejects extra fields, unsupported results, malformed speech and duplicate finals', () => {
    for (const overrides of [
      { range: '0:01–0:04' },
      { results: { items: [result('topic')] } },
      { results: { items: [{ ...result('action'), revision: 0 }] } },
      { suggestions: [{ ...card, raw: 'private' }] },
      { transcript: [speech, speech] },
      ...[
        { source: 'speaker' },
        { startMs: -1 },
        { endMs: 1_000 },
        { text: '\uD800' },
        { text: ' ' },
        { text: 'x'.repeat(MAX_TRANSCRIPT_LENGTH + 1) },
        { sessionId: 'raw' },
      ].map((part) => ({ transcript: [{ ...speech, ...part }] })),
    ]) {
      expect(parseSessionCopy({ ...review, ...overrides })).toBeNull();
    }
  });

  it('bounds item counts and the cumulative UTF-16 speech length', () => {
    const large = '🗣️'.repeat(1000);
    const count = Math.floor(MAX_COPY_SPEECH_LENGTH / large.length);
    const segments = Array.from({ length: count }, (_, index) => ({
      ...speech,
      segmentId: String(index),
      text: large,
    }));
    expect(
      parseSessionCopy({ ...review, transcript: segments }),
    ).not.toBeNull();
    expect(
      parseSessionCopy({
        ...review,
        transcript: [...segments, { ...speech, text: large }],
      }),
    ).toBeNull();
    expect(
      parseSessionCopy({
        ...review,
        transcript: Array(MAX_COPY_SEGMENTS + 1).fill(speech),
      }),
    ).toBeNull();
    expect(
      parseSessionCopy({
        ...review,
        suggestions: Array(SUGGESTION_SESSION_CARD_LIMIT + 1).fill(card),
      }),
    ).toBeNull();
  });
});

describe.each(formats)('selected content in %s', (format) => {
  it('produces identical bytes before and after the IPC parser rebuilds the review', () => {
    const parsed = parseSessionCopy(review);
    if (parsed?.phase !== 'review') throw new Error('Invalid review');
    const selection = availableCopySections(review);
    expect(formatSessionCopy(review, selection, format)).toBe(
      formatSessionCopy(parsed, selection, format),
    );
  });

  it('exports each selected section independently', () => {
    const sections = {
      transcript: speech.text,
      suggestions: card.title,
      decisions: 'Proposta decision',
      actions: 'Correção manual',
      questions: 'Proposta question',
      risks: 'Proposta risk',
      evidence: citation.url,
    } as const;
    for (const [name, marker] of Object.entries(sections)) {
      const document = formatSessionCopy(
        review,
        { ...none, [name]: true },
        format,
      );
      expect(document).toContain(marker);
      for (const [other, unused] of Object.entries(sections)) {
        if (name !== other) expect(document).not.toContain(unused);
      }
      if (name === 'evidence') {
        expect(document).toContain('Evidência action');
        expect(document).toContain('Evidência decision');
      }
    }
  });

  it('scopes supporting speech and sources to the selected result groups and cards', () => {
    const action = formatSessionCopy(
      review,
      { ...none, actions: true, evidence: true },
      format,
    );
    expect(action).toContain('Evidência action');
    expect(action).toContain('Proposta action');
    expect(action).toContain('Correção manual');
    expect(action).not.toContain(citation.url);
    expect(action).not.toContain('Evidência decision');
    const cardOnly = formatSessionCopy(
      review,
      { ...none, suggestions: true, evidence: true },
      format,
    );
    expect(cardOnly).toContain(citation.excerpt);
    expect(cardOnly).not.toContain('Evidência action');
    expect(
      formatSessionCopy(review, { ...none, suggestions: true }, format),
    ).not.toContain(citation.excerpt);
  });
});

it('exposes review decisions and sources as structured JSON without copy or session identity', () => {
  const document = JSON.parse(
    formatSessionCopy(
      review,
      { ...none, decisions: true, actions: true, evidence: true },
      'json',
    ),
  ) as unknown;
  expect(document).toEqual({
    incomplete: true,
    decisions: [
      {
        text: 'Proposta decision',
        groundedIn: 'meeting',
        revision: 1,
        reviewStatus: 'confirmed',
      },
    ],
    actions: [
      {
        text: 'Correção manual',
        originalText: 'Proposta action',
        groundedIn: 'inference',
        revision: 5,
        reviewStatus: 'corrected',
      },
    ],
    evidence: [
      { section: 'decisions', item: 1, speech: result('decision').evidence },
      { section: 'actions', item: 1, speech: result('action').evidence },
    ],
  });
});

it.each(['markdown', 'text'] as const)(
  'shows pending, confirmed, corrected, original text, truncated evidence and sources in %s',
  (format) => {
    const output = formatSessionCopy(
      review,
      availableCopySections(review),
      format,
    );
    for (const label of [
      'Cópia incompleta.',
      'Intervalo das falas incluídas: 0:02–0:04.',
      'A revisar · revisão 1 · Inferência',
      'Confirmado por você · revisão 1 · Fato da reunião',
      'Corrigido por você · revisão 5 · Inferência',
      'Proposta original: Proposta action',
      'Evidência question…',
      '[0:02–0:04] Microfone',
      citation.excerpt,
    ])
      expect(output).toContain(label);
    if (format === 'text') {
      expect(output).not.toMatch(/^#+ /m);
      expect(output).not.toMatch(/^ {4}/m);
    }
  },
);

it('keeps multiline review text and evidence literal in Markdown', () => {
  const image = '![imagem](https://example.invalid/img)';
  const item = result('action');
  const copy = {
    ...review,
    results: {
      items: [
        {
          ...item,
          correctedText: `Ajustar\r\n\r${image}`,
          evidence: [
            { ...speech, truncated: false, text: `Trecho\r<img>\n${image}` },
          ],
        },
      ],
    },
  };
  const markdown = formatSessionCopy(
    copy,
    { ...none, actions: true, evidence: true },
    'markdown',
  );
  expect(markdown).toContain(`    Ajustar\n    \n    ${image}`);
  expect(markdown).toContain(`    Trecho\n    <img>\n    ${image}`);
});
