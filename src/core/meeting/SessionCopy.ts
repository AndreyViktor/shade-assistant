import {
  MAX_COPY_SEGMENTS,
  MAX_COPY_SPEECH_LENGTH,
} from '../../contracts/meeting/sessionCopy';
import type {
  SessionCopyReview,
  SessionCopySnapshot,
} from '../../contracts/meeting/sessionCopy';
import type { MeetingResultsSnapshot } from '../../contracts/meeting/meetingResult';
import { SUGGESTION_SESSION_CARD_LIMIT } from '../../contracts/meeting/suggestion';
import type { SuggestionContent } from '../../contracts/meeting/suggestion';
import type { SpeechSegment } from '../../contracts/meeting/localTranscript';
import type { SuggestionRating } from '../../contracts/meeting/suggestionFeedback';
import type { SuggestionResult } from '../suggestions/SuggestionProvider';
import {
  SessionReplay,
  type ReplayArchive,
  type ReplayAttempt,
} from './SessionReplay';
import {
  isMicrophoneEcho,
  reconcileSpeech,
} from '../transcription/TranscriptReconciler';

/** Owned by one main-process window. Only the explicit stop freezes a copy for review. */
export class SessionCopy {
  private state: SessionCopySnapshot | undefined;
  private finals: SpeechSegment[] = [];
  private readonly microphoneEchoIds = new Set<string>();
  private readonly cards = new Map<string, SuggestionContent>();
  private replay: SessionReplay | undefined;
  private speechLength = 0;
  private speechFull = false;

  start(id: string, prepareReplay = false): void {
    this.clear();
    this.state = { phase: 'preparing', id, incomplete: false, hasCards: false };
    if (prepareReplay) this.replay = new SessionReplay();
  }

  recordAttempt(attempt: ReplayAttempt, result?: SuggestionResult): void {
    this.replay?.record(attempt, result);
  }

  finishReplay(
    getRatings: () => SuggestionRating[],
  ): ReplayArchive | undefined {
    return this.replay?.finish(this.cards, getRatings());
  }

  revokeReplay(): void {
    this.replay = undefined;
  }

  receive(event: SpeechSegment): void {
    if (
      this.state?.phase !== 'preparing' ||
      event.type !== 'final' ||
      event.sessionId !== this.state.id ||
      this.speechFull
    )
      return;
    const next = reconcileSpeech(this.finals, event);
    if (next === this.finals) return;
    if (
      next.length > MAX_COPY_SEGMENTS ||
      this.speechLength + event.text.length > MAX_COPY_SPEECH_LENGTH
    ) {
      this.speechFull = true;
      this.state.incomplete = true;
      return;
    }
    this.finals = next;
    this.speechLength += event.text.length;

    // Spread the word matching over the session. A late system final can change
    // the echo verdict only for microphone speech that overlaps its interval.
    if (event.source === 'mic') this.updateEcho(event);
    else {
      for (const part of next) {
        if (
          part.source === 'mic' &&
          part.startMs < event.endMs &&
          event.startMs < part.endMs
        )
          this.updateEcho(part);
      }
    }
  }

  private updateEcho(mic: SpeechSegment): void {
    if (isMicrophoneEcho(mic, this.finals))
      this.microphoneEchoIds.add(mic.segmentId);
    else this.microphoneEchoIds.delete(mic.segmentId);
  }

  addCard(
    id: string,
    content: SuggestionContent,
    attemptNumber?: number,
    index?: number,
  ): void {
    if (this.state?.phase !== 'preparing' || this.cards.has(id)) return;
    if (this.cards.size >= SUGGESTION_SESSION_CARD_LIMIT) {
      this.state.incomplete = true;
      return;
    }
    this.cards.set(id, structuredClone(content));
    if (attemptNumber !== undefined && index !== undefined)
      this.replay?.link(attemptNumber, index, id);
    this.state.hasCards = true;
  }

  dismiss(id: string): void {
    if (this.state?.phase !== 'preparing') return;
    this.cards.delete(id);
    this.replay?.dismiss(id);
    this.state.hasCards = this.cards.size > 0;
  }

  clearCards(): void {
    this.cards.clear();
    this.revokeReplay();
    if (this.state?.phase === 'preparing') this.state.hasCards = false;
  }

  finish(results: MeetingResultsSnapshot, replayIncomplete = false): void {
    if (this.state?.phase !== 'preparing') return;
    // A late system final can reveal an echo after the live context has moved on.
    const retainedSpeech = (
      part: Pick<SpeechSegment, 'source' | 'segmentId'>,
    ) => part.source !== 'mic' || !this.microphoneEchoIds.has(part.segmentId);
    const review: SessionCopyReview = {
      phase: 'review',
      id: this.state.id,
      incomplete: this.state.incomplete || replayIncomplete,
      ...(this.replay && { evaluationArchive: true }),
      transcript: this.finals
        .filter(retainedSpeech)
        .map(({ source, segmentId, startMs, endMs, text }) => ({
          source,
          segmentId,
          startMs,
          endMs,
          text,
        })),
      suggestions: [...this.cards.values()],
      results: {
        items: results.items.filter(
          (item) =>
            item.kind !== 'topic' && item.evidence.every(retainedSpeech),
        ),
      },
    };
    this.clear();
    this.state = review;
  }

  setArchiveStatus(id: string, status: 'saved' | 'failed'): void {
    if (this.state?.phase === 'review' && this.state.id === id)
      this.state.archiveStatus = status;
  }

  snapshot(): SessionCopySnapshot | undefined {
    return this.state && { ...this.state };
  }

  clear(): void {
    this.state = undefined;
    this.finals = [];
    this.microphoneEchoIds.clear();
    this.speechLength = 0;
    this.speechFull = false;
    this.cards.clear();
    this.revokeReplay();
  }
}
