import {
  MAX_COPY_SEGMENTS,
  MAX_COPY_SPEECH_LENGTH,
} from '../../contracts/meeting/sessionCopy';
import type {
  SessionCopyReview,
  SessionCopySnapshot,
} from '../../contracts/meeting/sessionCopy';
import { SUGGESTION_SESSION_CARD_LIMIT } from '../../contracts/meeting/suggestion';
import type { SuggestionContent } from '../../contracts/meeting/suggestion';
import type { SpeechSegment } from '../../contracts/meeting/localTranscript';
import {
  isMicrophoneEcho,
  reconcileSpeech,
} from '../transcription/TranscriptReconciler';

function time(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

// CommonMark indented blocks keep dictated HTML, fences, links and images inert.
function literal(text: string): string {
  return '    ' + text.replace(/\r\n|[\r\n]/gu, '\n    ');
}

function formatCard(card: SuggestionContent): string {
  const categories = {
    answer: 'Resposta',
    question: 'Pergunta',
    warning: 'Alerta',
    action: 'Ação',
  };
  const lines = [
    `${categories[card.category]} · ${card.title}`,
    card.body,
    card.groundedIn === 'meeting'
      ? 'Base: fala da reunião'
      : 'Hipótese / sugestão a confirmar',
  ];
  if (card.citation) {
    const { startMs, excerpt, title, url } = card.citation;
    lines.push(`Fala (${time(startMs)}): ${excerpt}`, `Fonte: ${title}`, url);
  }
  return literal(lines.join('\n'));
}

/** Owned by one main-process window. Only the explicit stop freezes a copy for review. */
export class SessionCopy {
  private state: SessionCopySnapshot | undefined;
  private finals: SpeechSegment[] = [];
  private readonly microphoneEchoIds = new Set<string>();
  private readonly cards = new Map<string, string>();
  private speechLength = 0;
  private speechFull = false;

  start(id: string): void {
    this.clear();
    this.state = { phase: 'preparing', id, incomplete: false, hasCards: false };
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

  addCard(id: string, content: SuggestionContent): void {
    if (this.state?.phase !== 'preparing' || this.cards.has(id)) return;
    if (this.cards.size >= SUGGESTION_SESSION_CARD_LIMIT) {
      this.state.incomplete = true;
      return;
    }
    this.cards.set(id, formatCard(content));
    this.state.hasCards = true;
  }

  dismiss(id: string): void {
    if (this.state?.phase !== 'preparing') return;
    this.cards.delete(id);
    this.state.hasCards = this.cards.size > 0;
  }

  clearCards(): void {
    this.cards.clear();
    if (this.state?.phase === 'preparing') this.state.hasCards = false;
  }

  finish(): void {
    if (this.state?.phase !== 'preparing') return;
    const finals = this.finals.filter(
      (part) =>
        part.source !== 'mic' || !this.microphoneEchoIds.has(part.segmentId),
    );
    const transcript = finals
      .map((part) =>
        literal(
          `[${time(part.startMs)}–${time(part.endMs)}] ${part.source === 'mic' ? 'Microfone' : 'Áudio do sistema'}\n${part.text}`,
        ),
      )
      .join('\n\n');
    const first = finals[0];
    const review: SessionCopyReview = {
      phase: 'review',
      id: this.state.id,
      incomplete: this.state.incomplete,
      transcript,
      range: first
        ? `${time(first.startMs)}–${time(Math.max(...finals.map((part) => part.endMs)))}`
        : '',
      suggestions: [...this.cards.values()].join('\n\n'),
    };
    this.clear();
    this.state = review;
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
  }
}
