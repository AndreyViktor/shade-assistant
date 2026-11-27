import {
  MEETING_RESULT_ITEM_LIMIT_PER_KIND,
  MEETING_RESULT_TEXT_LIMIT,
} from '../../contracts/meeting/meetingResult';
import type {
  MeetingResultEvidence,
  MeetingResultItem,
  MeetingResultReview,
  MeetingEvidenceReference,
  MeetingResultsSnapshot,
  MeetingResultUpdate,
} from '../../contracts/meeting/meetingResult';
import type { MeetingContext } from './ContextManager';

/** Session-local, evidence-checked structured results. Model references have no
 * authority until they resolve to final speech in the exact dispatched context.
 */
export class MeetingResultStore {
  private items: MeetingResultItem[] = [];
  /** Revisions survive removal during a session so stale UI actions never revive. */
  private readonly revisions = new Map<string, number>();

  apply(updates: MeetingResultUpdate[], context: MeetingContext): void {
    const evidenceIndex = new Map<string, MeetingResultEvidence>();
    for (const segment of [
      ...context.summary,
      ...context.recent.filter((item) => item.type === 'final'),
    ]) {
      const text = truncateEvidence(segment.text);
      evidenceIndex.set(`${segment.source}:${segment.segmentId}`, {
        source: segment.source,
        segmentId: segment.segmentId,
        startMs: segment.startMs,
        endMs: segment.endMs,
        text,
        truncated:
          ('truncated' in segment && segment.truncated) ||
          text.length < segment.text.length,
      });
    }
    for (const update of updates) {
      const evidence = update.evidence.map((reference) =>
        evidenceIndex.get(`${reference.source}:${reference.segmentId}`),
      );
      if (evidence.some((item) => !item)) continue;
      const resolved = evidence.filter((item): item is MeetingResultEvidence =>
        Boolean(item),
      );
      const existingIndex = this.items.findIndex(
        ({ key }) => key === update.key,
      );
      if (update.operation === 'remove') {
        const existing = this.items[existingIndex];
        const latestExistingStart = Math.max(
          ...(existing?.evidence.map(({ startMs }) => startMs) ?? []),
        );
        if (
          update.groundedIn === 'meeting' &&
          existing?.kind === update.kind &&
          resolved.some(({ startMs }) => startMs > latestExistingStart)
        ) {
          this.items.splice(existingIndex, 1);
          this.nextRevision(existing.key);
        }
        continue;
      }
      const existing = this.items[existingIndex];
      const sameEvidence =
        existing?.evidence.length === resolved.length &&
        resolved.every((candidate) =>
          existing.evidence.some(
            (item) =>
              item.source === candidate.source &&
              item.segmentId === candidate.segmentId &&
              item.text === candidate.text &&
              item.startMs === candidate.startMs &&
              item.endMs === candidate.endMs,
          ),
        );
      // Repeated generations over unchanged speech must not undo a human review.
      if (
        existing?.kind === update.kind &&
        existing.text === update.text &&
        existing.groundedIn === update.groundedIn &&
        sameEvidence
      )
        continue;
      const repeated = this.items.some(
        (item) =>
          item.key !== update.key &&
          item.kind === update.kind &&
          normalizeResultText(item.text) === normalizeResultText(update.text),
      );
      if (repeated) continue;
      const item: MeetingResultItem = {
        key: update.key,
        kind: update.kind,
        text: update.text,
        groundedIn: update.groundedIn,
        evidence: resolved,
        revision: this.nextRevision(update.key),
        reviewStatus: 'pending',
      };
      if (existingIndex >= 0) {
        if (this.items[existingIndex]?.kind === update.kind)
          this.items[existingIndex] = item;
        continue;
      }
      if (update.kind === 'topic') {
        for (const previous of this.items.filter(
          ({ kind }) => kind === 'topic',
        ))
          this.nextRevision(previous.key);
        this.items = this.items.filter(({ kind }) => kind !== 'topic');
        this.items.unshift(item);
        continue;
      }
      if (
        this.items.filter(({ kind }) => kind === update.kind).length >=
        MEETING_RESULT_ITEM_LIMIT_PER_KIND
      )
        continue;
      this.items.push(item);
    }
  }

  snapshot(): MeetingResultsSnapshot {
    return {
      items: this.items.map((item) => ({
        ...item,
        evidence: item.evidence.map((evidence) => ({ ...evidence })),
      })),
    };
  }

  /** Remove claims tied to speech that was explicitly reclassified as an echo. */
  removeEvidence(references: MeetingEvidenceReference[]): void {
    if (!references.length) return;
    const removed = new Set(
      references.map(({ source, segmentId }) => `${source}:${segmentId}`),
    );
    const retained: MeetingResultItem[] = [];
    for (const item of this.items) {
      if (
        item.evidence.some(({ source, segmentId }) =>
          removed.has(`${source}:${segmentId}`),
        )
      ) {
        this.nextRevision(item.key);
      } else retained.push(item);
    }
    this.items = retained;
  }

  /** Apply a review only to the exact still-visible proposal revision. */
  review(review: MeetingResultReview): boolean {
    const index = this.items.findIndex(
      (item) => item.key === review.key && item.revision === review.revision,
    );
    const item = this.items[index];
    if (!item || item.kind === 'topic') return false;
    if (review.operation === 'confirm' && item.reviewStatus !== 'pending')
      return false;
    if (review.operation === 'dismiss') {
      this.items.splice(index, 1);
      this.nextRevision(item.key);
      return true;
    }
    const revision = this.nextRevision(item.key);
    if (review.operation === 'confirm') {
      this.items[index] = { ...item, revision, reviewStatus: 'confirmed' };
    } else if (review.operation === 'correct') {
      this.items[index] = {
        ...item,
        revision,
        reviewStatus: 'corrected',
        correctedText: review.text,
      };
    }
    return true;
  }

  clear(): void {
    this.items = [];
    this.revisions.clear();
  }

  private nextRevision(key: string): number {
    const revision = (this.revisions.get(key) ?? 0) + 1;
    this.revisions.set(key, revision);
    return revision;
  }
}

function normalizeResultText(text: string): string {
  return text
    .normalize('NFKC')
    .toLocaleLowerCase('pt-BR')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncateEvidence(text: string): string {
  if (text.length <= MEETING_RESULT_TEXT_LIMIT) return text;
  let result = text.slice(0, MEETING_RESULT_TEXT_LIMIT);
  if (/\p{Surrogate}$/u.test(result)) result = result.slice(0, -1);
  return result;
}
