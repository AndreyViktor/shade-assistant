import { isProtocolId } from '../native/protocol';
import {
  isCopyFormat,
  parseCopySelection,
  parseSessionCopy,
} from '../meeting/sessionCopy';
import type {
  CopyFormat,
  CopySelection,
  SessionCopySnapshot,
} from '../meeting/sessionCopy';
import { parseSuggestionSession } from '../meeting/suggestionSession';
import type { SuggestionSessionSnapshot } from '../meeting/suggestionSession';
import { parseLocalTranscript } from '../meeting/localTranscript';
import type { LocalTranscriptSnapshot } from '../meeting/localTranscript';
import { isSuggestionId } from '../meeting/suggestion';
import { parseDemoSnapshot } from '../meeting/demo';
import type { DemoSnapshot } from '../meeting/demo';
import { hasExactKeys } from '../validation';
import { parseSessionSnapshot, parseSessionStart } from '../meeting/session';
import type { SessionSnapshot, SessionStart } from '../meeting/session';
import { parseStatusResult } from './appStatus';
import type { IpcErrorCode } from './appStatus';
import {
  parseMeetingResultReview,
  parseMeetingResults,
} from '../meeting/meetingResult';
import type {
  MeetingResultReview,
  MeetingResultsSnapshot,
} from '../meeting/meetingResult';
import {
  isFeedbackComment,
  isSuggestionFeedbackValue,
} from '../meeting/suggestionFeedback';
import type { SuggestionFeedbackValue } from '../meeting/suggestionFeedback';

export const SESSION_CHANNEL = 'meeting-copilot:session';
export const SESSION_IPC_VERSION = 15;
export type SessionRequest =
  | {
      version: typeof SESSION_IPC_VERSION;
      action:
        | 'read'
        | 'pause'
        | 'resume'
        | 'stop'
        | 'revoke-suggestions'
        | 'revoke-visual-shortcut';
    }
  | {
      version: typeof SESSION_IPC_VERSION;
      action: 'start';
      options: SessionStart;
    }
  | {
      version: typeof SESSION_IPC_VERSION;
      action: 'save-copy';
      id: string;
      format: CopyFormat;
      selection: CopySelection;
    }
  | {
      version: typeof SESSION_IPC_VERSION;
      action:
        | 'discard-copy'
        | 'clear-copy-cards'
        | 'dismiss-suggestion'
        | 'open-citation';
      id: string;
    }
  | {
      version: typeof SESSION_IPC_VERSION;
      action: 'review-result';
      sessionId: string;
      review: MeetingResultReview;
    }
  | {
      version: typeof SESSION_IPC_VERSION;
      action: 'rate-suggestion';
      id: string;
      feedback: SuggestionFeedbackValue;
      comment?: string;
    }
  | {
      version: typeof SESSION_IPC_VERSION;
      action: 'clear-suggestion-feedback' | 'export-suggestion-feedback';
    };
export type SessionResult =
  | {
      version: typeof SESSION_IPC_VERSION;
      ok: true;
      session: SessionSnapshot;
      demo: DemoSnapshot;
      local: LocalTranscriptSnapshot | null;
      suggestions: SuggestionSessionSnapshot;
      results: MeetingResultsSnapshot;
      copy?: SessionCopySnapshot;
    }
  | {
      version: typeof SESSION_IPC_VERSION;
      ok: false;
      code: IpcErrorCode;
    };

export function parseSessionRequest(value: unknown): SessionRequest | null {
  if (
    hasExactKeys(value, ['version', 'action', 'sessionId', 'review']) &&
    value.version === SESSION_IPC_VERSION &&
    value.action === 'review-result' &&
    isProtocolId(value.sessionId)
  ) {
    const review = parseMeetingResultReview(value.review);
    return review
      ? {
          version: SESSION_IPC_VERSION,
          action: value.action,
          sessionId: value.sessionId,
          review,
        }
      : null;
  }
  if (
    hasExactKeys(value, ['version', 'action']) &&
    value.version === SESSION_IPC_VERSION &&
    (value.action === 'read' ||
      value.action === 'pause' ||
      value.action === 'resume' ||
      value.action === 'stop' ||
      value.action === 'revoke-suggestions' ||
      value.action === 'revoke-visual-shortcut' ||
      value.action === 'clear-suggestion-feedback' ||
      value.action === 'export-suggestion-feedback')
  ) {
    return { version: SESSION_IPC_VERSION, action: value.action };
  }
  if (
    hasExactKeys(value, ['version', 'action', 'options']) &&
    value.version === SESSION_IPC_VERSION &&
    value.action === 'start'
  ) {
    const options = parseSessionStart(value.options);
    return options
      ? { version: SESSION_IPC_VERSION, action: 'start', options }
      : null;
  }
  if (
    hasExactKeys(value, ['version', 'action', 'id', 'format', 'selection']) &&
    value.version === SESSION_IPC_VERSION &&
    value.action === 'save-copy' &&
    isCopyFormat(value.format) &&
    isProtocolId(value.id)
  ) {
    const selection = parseCopySelection(value.selection);
    if (selection)
      return {
        version: SESSION_IPC_VERSION,
        action: value.action,
        id: value.id,
        format: value.format,
        selection,
      };
  }
  if (
    hasExactKeys(value, ['version', 'action', 'id']) &&
    value.version === SESSION_IPC_VERSION &&
    (value.action === 'clear-copy-cards' || value.action === 'discard-copy') &&
    isProtocolId(value.id)
  )
    return { version: SESSION_IPC_VERSION, action: value.action, id: value.id };
  if (
    hasExactKeys(value, ['version', 'action', 'id']) &&
    value.version === SESSION_IPC_VERSION &&
    (value.action === 'dismiss-suggestion' ||
      value.action === 'open-citation') &&
    isSuggestionId(value.id)
  ) {
    return {
      version: SESSION_IPC_VERSION,
      action: value.action,
      id: value.id,
    };
  }
  if (
    (hasExactKeys(value, ['version', 'action', 'id', 'feedback']) ||
      (hasExactKeys(value, [
        'version',
        'action',
        'id',
        'feedback',
        'comment',
      ]) &&
        isFeedbackComment(value.comment))) &&
    value.version === SESSION_IPC_VERSION &&
    value.action === 'rate-suggestion' &&
    isSuggestionId(value.id) &&
    isSuggestionFeedbackValue(value.feedback)
  ) {
    return {
      version: SESSION_IPC_VERSION,
      action: 'rate-suggestion',
      id: value.id,
      feedback: value.feedback,
      ...(isFeedbackComment(value.comment) && { comment: value.comment }),
    };
  }
  return null;
}

export function parseSessionResult(value: unknown): SessionResult {
  if (
    hasExactKeys(value, [
      'version',
      'ok',
      'session',
      'demo',
      'local',
      'suggestions',
      'results',
      ...(typeof value === 'object' && value !== null && 'copy' in value
        ? ['copy']
        : []),
    ]) &&
    value.version === SESSION_IPC_VERSION &&
    value.ok === true
  ) {
    const session = parseSessionSnapshot(value.session);
    const demo = parseDemoSnapshot(value.demo);
    const suggestions = parseSuggestionSession(value.suggestions);
    const results = parseMeetingResults(value.results);
    const copy = parseSessionCopy(value.copy);
    try {
      const local = parseLocalTranscript(value.local);
      if (
        session &&
        demo &&
        (!demo.transcript?.speaker ||
          (session.mode === 'demo' &&
            (session.phase === 'running' || session.phase === 'paused'))) &&
        suggestions &&
        results &&
        (!('copy' in value) ||
          (copy && isSessionCopyConsistent(copy, session, local))) &&
        (results.items.length === 0 ||
          (suggestions.status !== 'disabled' &&
            session.consent.context &&
            (session.phase === 'running' || session.phase === 'paused') &&
            local !== null)) &&
        (session.mode === 'apple-local' ||
          (local === null &&
            suggestions.status === 'disabled' &&
            suggestions.items.length === 0 &&
            suggestions.remainingRequests === 0))
      )
        return {
          version: SESSION_IPC_VERSION,
          ok: true,
          session,
          demo,
          local,
          suggestions,
          results,
          ...(copy ? { copy } : {}),
        };
    } catch {
      return {
        version: SESSION_IPC_VERSION,
        ok: false,
        code: 'INVALID_RESPONSE',
      };
    }
  }
  const failure = parseStatusResult(
    hasExactKeys(value, ['version', 'ok', 'code']) &&
      value.version === SESSION_IPC_VERSION
      ? { ...value, version: 1 }
      : null,
  );
  return failure.ok
    ? {
        version: SESSION_IPC_VERSION,
        ok: false,
        code: 'INVALID_RESPONSE',
      }
    : { ...failure, version: SESSION_IPC_VERSION };
}

function isSessionCopyConsistent(
  copy: SessionCopySnapshot,
  session: SessionSnapshot,
  local: LocalTranscriptSnapshot | null,
): boolean {
  if (session.mode !== 'apple-local') return false;
  if (copy.phase === 'review')
    return (
      session.phase === 'stopped' &&
      !session.consent.capture &&
      !session.consent.context &&
      local === null
    );
  return (
    (session.phase === 'running' || session.phase === 'paused') &&
    session.consent.capture &&
    local?.config.sessionId === copy.id
  );
}
