import { parseSuggestionAuthorization } from './suggestionSession';
import type { SuggestionAuthorization } from './suggestionSession';
import { hasExactKeys } from '../validation';
import type { AudioSource, TranscriptionLocale } from '../native/protocol';

export type SessionMode = 'demo' | 'apple-local' | 'openai-stt';
export type SessionPhase = 'idle' | 'running' | 'paused' | 'stopped';
export type SessionConsent = {
  capture: boolean;
  context: boolean;
  remoteAudio: boolean;
};
export type SessionStart =
  | { mode: 'demo'; consent: SessionConsent }
  | {
      mode: 'apple-local';
      consent: SessionConsent;
      locale: TranscriptionLocale;
      sources: AudioSource[];
      suggestions?: SuggestionAuthorization;
      prepareCopy?: true;
      prepareReplay?: true;
      visualShortcut?: true;
    }
  | { mode: 'openai-stt'; consent: SessionConsent };
export type SessionSnapshot = {
  phase: SessionPhase;
  mode: SessionMode;
  consent: SessionConsent;
  visualShortcut?: true;
};

export function parseSessionStart(value: unknown): SessionStart | null {
  if (typeof value !== 'object' || value === null) return null;
  if (hasExactKeys(value, ['mode', 'consent'])) {
    const consent = parseSessionConsent(value.consent);
    if (!consent) return null;
    return value.mode === 'demo' || value.mode === 'openai-stt'
      ? { mode: value.mode, consent }
      : null;
  }
  const localKeys = ['mode', 'consent', 'locale', 'sources'];
  if (Object.hasOwn(value, 'suggestions')) localKeys.push('suggestions');
  if (Object.hasOwn(value, 'prepareCopy')) localKeys.push('prepareCopy');
  if (Object.hasOwn(value, 'prepareReplay')) localKeys.push('prepareReplay');
  if (Object.hasOwn(value, 'visualShortcut')) localKeys.push('visualShortcut');
  if (!hasExactKeys(value, localKeys)) return null;
  const consent = parseSessionConsent(value.consent);
  if (!consent) return null;
  const suggestions =
    'suggestions' in value
      ? parseSuggestionAuthorization(value.suggestions)
      : null;
  if (
    (!('prepareCopy' in value) || value.prepareCopy === true) &&
    (!('visualShortcut' in value) || value.visualShortcut === true) &&
    (!('prepareReplay' in value) ||
      (value.prepareReplay === true &&
        value.prepareCopy === true &&
        !!suggestions)) &&
    value.mode === 'apple-local' &&
    !consent.remoteAudio &&
    (consent.context ? suggestions !== null : !('suggestions' in value)) &&
    (value.locale === 'pt-BR' || value.locale === 'en-US') &&
    Array.isArray(value.sources) &&
    value.sources.length >= 1 &&
    value.sources.length <= 2 &&
    value.sources.every(isAudioSource) &&
    new Set(value.sources).size === value.sources.length &&
    (suggestions?.meetingProfile !== 'video-fact-check' ||
      value.sources.includes('system'))
  )
    return {
      mode: 'apple-local',
      consent,
      locale: value.locale,
      sources: [...value.sources],
      ...(value.prepareCopy === true ? { prepareCopy: true as const } : {}),
      ...(value.prepareReplay === true ? { prepareReplay: true as const } : {}),
      ...(value.visualShortcut === true
        ? { visualShortcut: true as const }
        : {}),
      ...(suggestions ? { suggestions } : {}),
    };
  return null;
}

export function parseSessionSnapshot(value: unknown): SessionSnapshot | null {
  if (
    !hasExactKeys(value, [
      'phase',
      'mode',
      'consent',
      ...(typeof value === 'object' &&
      value !== null &&
      'visualShortcut' in value
        ? ['visualShortcut']
        : []),
    ]) ||
    (value.phase !== 'idle' &&
      value.phase !== 'running' &&
      value.phase !== 'paused' &&
      value.phase !== 'stopped')
  )
    return null;
  const consent = parseSessionConsent(value.consent);
  if (
    !consent ||
    (value.mode !== 'demo' &&
      value.mode !== 'apple-local' &&
      value.mode !== 'openai-stt') ||
    (value.mode === 'demo' &&
      (consent.capture || consent.context || consent.remoteAudio)) ||
    (value.mode === 'apple-local' && consent.remoteAudio) ||
    ('visualShortcut' in value &&
      (value.visualShortcut !== true ||
        value.mode !== 'apple-local' ||
        (value.phase !== 'running' && value.phase !== 'paused')))
  )
    return null;
  return {
    phase: value.phase,
    mode: value.mode,
    consent,
    ...(value.visualShortcut === true ? { visualShortcut: true as const } : {}),
  };
}

function parseSessionConsent(value: unknown): SessionConsent | null {
  if (
    !hasExactKeys(value, ['capture', 'context', 'remoteAudio']) ||
    typeof value.capture !== 'boolean' ||
    typeof value.context !== 'boolean' ||
    typeof value.remoteAudio !== 'boolean'
  )
    return null;
  return {
    capture: value.capture,
    context: value.context,
    remoteAudio: value.remoteAudio,
  };
}

function isAudioSource(value: unknown): value is AudioSource {
  return value === 'mic' || value === 'system';
}
