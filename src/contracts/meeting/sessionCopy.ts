import {
  MAX_TRANSCRIPT_LENGTH,
  isProtocolId,
  isProtocolTime,
} from '../native/protocol';
import type { AudioSource } from '../native/protocol';
import { hasExactKeys } from '../validation';
import {
  parseMeetingResults,
  type MeetingResultsSnapshot,
} from './meetingResult';
import {
  parseSuggestionContent,
  SUGGESTION_SESSION_CARD_LIMIT,
  type SuggestionContent,
} from './suggestion';
import { COPY_SECTION_LABELS } from './formatSessionCopy';

export {
  availableCopySections,
  COPY_SECTION_LABELS,
  copyTranscriptRange,
  formatSessionCopy,
} from './formatSessionCopy';

export const MAX_COPY_SEGMENTS = 1_000;
export const MAX_COPY_SPEECH_LENGTH = 1_000_000;

export const COPY_FORMAT_LABELS = {
  markdown: 'Markdown',
  text: 'Texto',
  json: 'JSON',
} as const;
export type CopyFormat = keyof typeof COPY_FORMAT_LABELS;
export type CopySelection = Record<keyof typeof COPY_SECTION_LABELS, boolean>;

export type CopySpeech = {
  source: AudioSource;
  segmentId: string;
  startMs: number;
  endMs: number;
  text: string;
};

type CopyIdentity = { id: string; incomplete: boolean };
export type SessionCopyReview = CopyIdentity & {
  phase: 'review';
  archiveStatus?: 'saved' | 'failed';
  evaluationArchive?: true;
  transcript: CopySpeech[];
  suggestions: SuggestionContent[];
  results: MeetingResultsSnapshot;
};
export type SessionCopySnapshot =
  | (CopyIdentity & { phase: 'preparing'; hasCards: boolean })
  | SessionCopyReview;

export function isCopyFormat(value: unknown): value is CopyFormat {
  return typeof value === 'string' && Object.hasOwn(COPY_FORMAT_LABELS, value);
}

export const COPY_SECTION_KEYS = Object.keys(
  COPY_SECTION_LABELS,
) as (keyof CopySelection)[];
function isSelection(value: unknown): value is CopySelection {
  return (
    hasExactKeys(value, COPY_SECTION_KEYS) &&
    COPY_SECTION_KEYS.every((key) => typeof value[key] === 'boolean')
  );
}

export function parseCopySelection(value: unknown): CopySelection | null {
  return isSelection(value) && Object.values(value).some(Boolean)
    ? { ...value }
    : null;
}

function parseTranscript(value: unknown): CopySpeech[] | null {
  if (!Array.isArray(value) || value.length > MAX_COPY_SEGMENTS) return null;
  const transcript: CopySpeech[] = [];
  const ids = new Set<string>();
  let length = 0;
  for (const part of value) {
    if (
      !hasExactKeys(part, [
        'source',
        'segmentId',
        'startMs',
        'endMs',
        'text',
      ]) ||
      (part.source !== 'mic' && part.source !== 'system') ||
      !isProtocolId(part.segmentId) ||
      !isProtocolTime(part.startMs) ||
      !isProtocolTime(part.endMs) ||
      part.startMs > part.endMs ||
      typeof part.text !== 'string' ||
      part.text.length > MAX_TRANSCRIPT_LENGTH ||
      !part.text.trim() ||
      /\p{Surrogate}/u.test(part.text)
    )
      return null;
    length += part.text.length;
    const id = `${part.source}:${part.segmentId}`;
    if (ids.has(id) || length > MAX_COPY_SPEECH_LENGTH) return null;
    ids.add(id);
    transcript.push({
      source: part.source,
      segmentId: part.segmentId,
      startMs: part.startMs,
      endMs: part.endMs,
      text: part.text,
    });
  }
  return transcript;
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
  const keys = [
    'phase',
    'id',
    'incomplete',
    'transcript',
    'suggestions',
    'results',
  ];
  if (
    typeof value === 'object' &&
    value !== null &&
    Object.hasOwn(value, 'archiveStatus')
  )
    keys.push('archiveStatus');
  if (
    typeof value === 'object' &&
    value !== null &&
    Object.hasOwn(value, 'evaluationArchive')
  )
    keys.push('evaluationArchive');
  if (
    !hasExactKeys(value, keys) ||
    value.phase !== 'review' ||
    ('evaluationArchive' in value && value.evaluationArchive !== true) ||
    ('archiveStatus' in value &&
      value.archiveStatus !== 'saved' &&
      value.archiveStatus !== 'failed') ||
    !isProtocolId(value.id) ||
    typeof value.incomplete !== 'boolean' ||
    !Array.isArray(value.suggestions) ||
    value.suggestions.length > SUGGESTION_SESSION_CARD_LIMIT
  )
    return null;
  const transcript = parseTranscript(value.transcript);
  const results = parseMeetingResults(value.results);
  if (
    !transcript ||
    !results ||
    results.items.some(({ kind }) => kind === 'topic')
  )
    return null;
  const suggestions: SuggestionContent[] = [];
  for (const item of value.suggestions) {
    const card = parseSuggestionContent(item);
    if (!card) return null;
    suggestions.push(card);
  }
  return {
    phase: 'review',
    id: value.id,
    incomplete: value.incomplete,
    ...(value.archiveStatus === 'saved' || value.archiveStatus === 'failed'
      ? { archiveStatus: value.archiveStatus }
      : {}),
    ...(value.evaluationArchive === true
      ? { evaluationArchive: true as const }
      : {}),
    transcript,
    suggestions,
    results,
  };
}
