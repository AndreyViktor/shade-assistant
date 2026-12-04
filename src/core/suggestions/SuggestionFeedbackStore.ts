import {
  emptySuggestionFeedback,
  SUGGESTION_FEEDBACK_VALUES,
} from '../../contracts/meeting/suggestionFeedback';
import type {
  SuggestionFeedbackSnapshot,
  SuggestionRating,
  SuggestionFeedbackValue,
} from '../../contracts/meeting/suggestionFeedback';

/** Session-local feedback. IDs never leave the session snapshot or enter exports. */
export class SuggestionFeedbackStore {
  private readonly ratings = new Map<string, SuggestionRating>();

  rate(
    suggestionId: string,
    value: SuggestionFeedbackValue,
    comment = this.ratings.get(suggestionId)?.comment,
  ): void {
    this.ratings.set(suggestionId, {
      suggestionId,
      value,
      ...(comment?.trim() && { comment: comment.trim() }),
    });
  }

  clear(): void {
    this.ratings.clear();
  }

  snapshot(): SuggestionFeedbackSnapshot {
    const snapshot = emptySuggestionFeedback();
    snapshot.ratings = Array.from(this.ratings.values(), (rating) => ({
      ...rating,
    }));
    snapshot.ratedCards = snapshot.ratings.length;
    for (const feedback of SUGGESTION_FEEDBACK_VALUES)
      snapshot.counts[feedback] = snapshot.ratings.filter(
        ({ value }) => value === feedback,
      ).length;
    return snapshot;
  }
}
