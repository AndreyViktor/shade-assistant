import { pathToFileURL } from 'node:url';
import { parseEvaluationCorpus } from './evaluate-suggestions.mts';
import interview from '../tests/fixtures/suggestion-evaluation/it-interview-v1.json' with { type: 'json' };
import paired from '../tests/fixtures/suggestion-evaluation/it-interview-eval-v1.json' with { type: 'json' };
import holdout from '../tests/fixtures/suggestion-evaluation/t094-interview-holdout-v1.json' with { type: 'json' };

type Split = 'development' | 'holdout';
type Segment = {
  startMs: number;
  endMs: number;
  source: string;
  locale: string;
  text: string;
};

function row(
  split: Split,
  meetingId: string,
  checkpoint: { id: string; expect: string; reason: string },
  condition: string,
  atMs: number,
  recent: Segment[],
  inputSource: string,
  labelSource: string,
) {
  if (
    recent.length === 0 ||
    recent.some(
      (segment, index) =>
        segment.startMs < 0 ||
        segment.endMs < segment.startMs ||
        segment.endMs > atMs ||
        segment.startMs < (recent[index - 1]?.startMs ?? 0),
    )
  )
    throw new Error(`Invalid chronological input for ${checkpoint.id}`);
  return {
    dataset_version: 't094-interview-v1',
    synthetic: true,
    split,
    meeting_id: meetingId,
    case_id: `${meetingId}.${checkpoint.id}.${condition}`,
    condition,
    at_ms: atMs,
    input: {
      meetingProfile: 'interview' as const,
      language: 'pt-BR' as const,
      context: { recent, summary: [] },
    },
    expected: { action: checkpoint.expect, reason: checkpoint.reason },
    provenance: {
      context: inputSource,
      label: labelSource,
      label_kind: 'synthetic-answer-key',
    },
  };
}

export function prepareOpikDataset(split: Split) {
  if (split === 'holdout') {
    if (!holdout.synthetic) throw new Error('Expected a synthetic holdout');
    const recent = holdout.turns.map(({ source, startMs, endMs, text }) => ({
      source,
      locale: 'pt-BR',
      startMs,
      endMs,
      text,
    }));
    return holdout.turns.map((turn, index) =>
      row(
        split,
        holdout.id,
        turn,
        'reference',
        turn.endMs,
        recent.slice(0, index + 1),
        holdout.id,
        holdout.id,
      ),
    );
  }
  if (!interview.synthetic) throw new Error('Expected a synthetic interview');
  const corpus = parseEvaluationCorpus(paired);
  return corpus.cases.flatMap((item) => {
    const checkpoint = interview.checkpoints.find(({ id }) => id === item.id);
    if (!checkpoint) throw new Error(`Missing answer key for ${item.id}`);
    return item.turns.map((turn) => {
      if (turn.expectAbstain !== (checkpoint.expect === 'abstain'))
        throw new Error(`Conflicting answer keys for ${item.id}`);
      return row(
        split,
        interview.id,
        checkpoint,
        turn.id,
        turn.atMs,
        turn.context.recent,
        corpus.id,
        interview.id,
      );
    });
  });
}

const invokedPath = process.argv[1];
if (invokedPath && import.meta.url === pathToFileURL(invokedPath).href) {
  const split = process.argv[2];
  if (
    process.argv.length !== 3 ||
    (split !== 'development' && split !== 'holdout')
  )
    throw new Error(
      'Usage: node scripts/prepare-opik-dataset.mts development|holdout',
    );
  process.stdout.write(
    `${JSON.stringify(prepareOpikDataset(split), null, 2)}\n`,
  );
}
