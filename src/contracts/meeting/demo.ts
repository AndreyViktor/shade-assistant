import { parseSuggestions } from './suggestion';
import type { Suggestion } from './suggestion';
import { isSpeakerAssignment } from './speaker';
import type { SpeakerAssignment } from './speaker';
import { hasExactKeys } from '../validation';

// Synthetic DEMO data only; this is not the native STT protocol (T012).
export const DEMO_SUGGESTION_LIMIT = 2;

export type DemoTranscript = {
  sequence: number;
  source: 'mic' | 'system';
  speaker?: SpeakerAssignment;
  locale: 'pt-BR';
  text: string;
};
export type DemoSnapshot = {
  transcript: DemoTranscript | null;
  suggestions: Suggestion[];
  completed: boolean;
};

export function emptyDemo(): DemoSnapshot {
  return { transcript: null, suggestions: [], completed: false };
}

function isSequence(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isText(value: unknown): value is string {
  return (
    typeof value === 'string' && value.trim().length > 0 && value.length <= 500
  );
}

export function parseDemoSnapshot(value: unknown): DemoSnapshot | null {
  if (
    !hasExactKeys(value, ['transcript', 'suggestions', 'completed']) ||
    typeof value.completed !== 'boolean'
  )
    return null;
  const transcript = value.transcript;
  const suggestions = parseSuggestions(
    value.suggestions,
    DEMO_SUGGESTION_LIMIT,
  );
  if (!suggestions || suggestions.some((card) => card.expiresAt === null))
    return null;
  let parsedTranscript: DemoTranscript | null = null;
  if (transcript !== null) {
    const keys = ['sequence', 'source', 'locale', 'text'];
    if (typeof transcript === 'object' && Object.hasOwn(transcript, 'speaker'))
      keys.push('speaker');
    if (
      !hasExactKeys(transcript, keys) ||
      !isSequence(transcript.sequence) ||
      (transcript.source !== 'mic' && transcript.source !== 'system') ||
      transcript.locale !== 'pt-BR' ||
      !isText(transcript.text)
    )
      return null;
    parsedTranscript = {
      sequence: transcript.sequence,
      source: transcript.source,
      locale: transcript.locale,
      text: transcript.text,
    };
    if (Object.hasOwn(transcript, 'speaker')) {
      if (
        transcript.source !== 'system' ||
        !isSpeakerAssignment(transcript.speaker)
      )
        return null;
      parsedTranscript.speaker = transcript.speaker;
    }
  }
  return {
    transcript: parsedTranscript,
    suggestions,
    completed: value.completed,
  };
}
