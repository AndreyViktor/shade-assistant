import type { FocusedMeetingProfileId } from '../../contracts/meeting/meetingProfile';
import type { MeetingResultUpdate } from '../../contracts/meeting/meetingResult';
import {
  SUGGESTION_SESSION_REQUEST_LIMIT,
  type SuggestionContent,
} from '../../contracts/meeting/suggestion';
import type { SuggestionAttempt } from '../../contracts/meeting/suggestionDiagnostics';
import type { SuggestionRating } from '../../contracts/meeting/suggestionFeedback';
import type { TranscriptionLocale } from '../../contracts/native/protocol';
import type { SuggestionResult } from '../suggestions/SuggestionProvider';

type ReplayCard = { id: string; content: SuggestionContent };
type ReplayOutput = {
  suggestions: ({ cardId: string | null; content: SuggestionContent } | null)[];
  resultUpdates: MeetingResultUpdate[];
};
export type ReplayAttempt = SuggestionAttempt & {
  model: string;
  language: TranscriptionLocale;
  meetingProfile: FocusedMeetingProfileId | 'none';
};
type RecordedAttempt = ReplayAttempt & { response: ReplayOutput | null };
export type ReplayArchive = {
  incomplete: boolean;
  attempts: RecordedAttempt[];
  cards: ReplayCard[];
  feedback: SuggestionRating[];
};

/** Session-only data. Never included in a renderer snapshot. */
export class SessionReplay {
  private readonly attempts = new Map<number, RecordedAttempt>();
  private readonly displayed = new Map<
    string,
    { number: number; index: number }
  >();
  private incomplete = false;

  record(attempt: ReplayAttempt, result?: SuggestionResult): void {
    if (this.attempts.has(attempt.number)) return;
    if (this.attempts.size >= SUGGESTION_SESSION_REQUEST_LIMIT) {
      this.incomplete = true;
      return;
    }
    const oversized = (attempt.requestBody?.length ?? 0) > 32_768;
    this.incomplete ||= oversized;
    this.attempts.set(attempt.number, {
      ...attempt,
      requestBody: oversized ? null : attempt.requestBody,
      response: result?.ok
        ? {
            suggestions: result.suggestions.map((content) => ({
              cardId: null,
              content,
            })),
            resultUpdates: result.resultUpdates ?? [],
          }
        : null,
    });
  }

  link(number: number, index: number, id: string): void {
    const card = this.attempts.get(number)?.response?.suggestions[index];
    if (!card) return;
    card.cardId = id;
    this.displayed.set(id, { number, index });
  }

  dismiss(id: string): void {
    const location = this.displayed.get(id);
    if (!location) return;
    const response = this.attempts.get(location.number)?.response;
    if (response) response.suggestions[location.index] = null;
    this.displayed.delete(id);
  }

  finish(
    cards: ReadonlyMap<string, SuggestionContent>,
    ratings: SuggestionRating[],
  ): ReplayArchive {
    return {
      incomplete: this.incomplete,
      attempts: [...this.attempts.values()],
      cards: Array.from(cards, ([id, content]) => ({ id, content })),
      feedback: ratings.filter(({ suggestionId }) => cards.has(suggestionId)),
    };
  }
}
