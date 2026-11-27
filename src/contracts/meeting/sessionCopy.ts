import { isProtocolId } from '../native/protocol';
import { hasExactKeys } from '../validation';
import { SUGGESTION_SESSION_CARD_LIMIT } from './suggestion';

export const MAX_COPY_SEGMENTS = 1_000;
export const MAX_COPY_SPEECH_LENGTH = 1_000_000;
// Indenting every line can add four characters per input character.
const MAX_TRANSCRIPT_MARKDOWN =
  5 * MAX_COPY_SPEECH_LENGTH + 128 * MAX_COPY_SEGMENTS;
// Includes indented multiline titles, bodies, citation titles, excerpts and URLs.
const MAX_CARD_MARKDOWN = 16_384 * SUGGESTION_SESSION_CARD_LIMIT;

type CopyIdentity = { id: string; incomplete: boolean };
export type SessionCopyReview = CopyIdentity & {
  phase: 'review';
  transcript: string;
  suggestions: string;
  range: string;
};
export type SessionCopySnapshot =
  | (CopyIdentity & { phase: 'preparing'; hasCards: boolean })
  | SessionCopyReview;

export type CopySelection = { transcript: boolean; suggestions: boolean };

export function parseCopySelection(value: unknown): CopySelection | null {
  if (
    !hasExactKeys(value, ['transcript', 'suggestions']) ||
    typeof value.transcript !== 'boolean' ||
    typeof value.suggestions !== 'boolean' ||
    !(value.transcript || value.suggestions)
  )
    return null;
  return { transcript: value.transcript, suggestions: value.suggestions };
}

export function parseSessionCopy(value: unknown): SessionCopySnapshot | null {
  if (
    hasExactKeys(value, ['phase', 'id', 'incomplete', 'hasCards']) &&
    value.phase === 'preparing' &&
    isProtocolId(value.id) &&
    typeof value.incomplete === 'boolean' &&
    typeof value.hasCards === 'boolean'
  ) {
    return {
      phase: 'preparing',
      id: value.id,
      incomplete: value.incomplete,
      hasCards: value.hasCards,
    };
  }
  if (
    hasExactKeys(value, [
      'phase',
      'id',
      'incomplete',
      'transcript',
      'suggestions',
      'range',
    ]) &&
    value.phase === 'review' &&
    isProtocolId(value.id) &&
    typeof value.incomplete === 'boolean' &&
    typeof value.transcript === 'string' &&
    value.transcript.length <= MAX_TRANSCRIPT_MARKDOWN &&
    typeof value.suggestions === 'string' &&
    value.suggestions.length <= MAX_CARD_MARKDOWN &&
    typeof value.range === 'string' &&
    (value.transcript === ''
      ? value.range === ''
      : /^\d{1,12}:[0-5]\d–\d{1,12}:[0-5]\d$/.test(value.range))
  ) {
    return {
      phase: 'review',
      id: value.id,
      incomplete: value.incomplete,
      transcript: value.transcript,
      suggestions: value.suggestions,
      range: value.range,
    };
  }
  return null;
}

/** Preview and file share exactly the same selection and Markdown. */
export function formatCopyMarkdown(
  review: SessionCopyReview,
  selection: CopySelection,
): string {
  const parts = ['# Cópia da reunião'];
  if (review.incomplete)
    parts.push(
      'Cópia incompleta. O limite de memória foi atingido durante a reunião.',
    );
  if (selection.transcript) {
    parts.push('## Conversa');
    if (review.range)
      parts.push(`Intervalo das falas incluídas: ${review.range}.`);
    parts.push(review.transcript || 'Nenhuma fala final.');
  }
  if (selection.suggestions)
    parts.push('## Sugestões', review.suggestions || 'Nenhum cartão.');
  return parts.join('\n\n') + '\n';
}
