// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';

type InterviewFixture = {
  schemaVersion: 1;
  id: string;
  synthetic: true;
  locale: 'pt-BR';
  turns: Array<{
    id: string;
    atMs: number;
    speaker: string;
    source: 'mic' | 'system';
    text: string;
  }>;
  checkpoints: Array<{
    id: string;
    atMs: number;
    expect: 'assist' | 'abstain';
    turnsThrough: number;
    reason: string;
  }>;
  controls: Record<
    'useful' | 'bad',
    Array<{
      checkpointId: string;
      shownAtMs: number;
      useful: boolean;
      relevant: boolean;
      novel: boolean;
      evidenceAdherent: boolean;
      inventedPersonalClaim: boolean;
      semanticGroup: string;
      reformulation: boolean;
    }>
  >;
};

const maxCardDelayMs = 5000;

async function loadFixture(): Promise<InterviewFixture> {
  const url = new URL(
    '../fixtures/suggestion-evaluation/it-interview-v1.json',
    import.meta.url,
  );
  return JSON.parse(await readFile(url, 'utf8')) as InterviewFixture;
}

it('replays the synthetic backend interview chronologically with role and checkpoint context', async () => {
  const fixture = await loadFixture();
  expect(fixture).toMatchObject({
    schemaVersion: 1,
    id: 't089-it-interview-v1',
    synthetic: true,
    locale: 'pt-BR',
  });
  expect(fixture.turns.map((turn) => turn.atMs)).toEqual(
    [...fixture.turns.map((turn) => turn.atMs)].sort((a, b) => a - b),
  );
  expect(fixture.turns.filter((turn) => turn.source === 'system')).toHaveLength(
    6,
  );
  expect(fixture.turns.filter((turn) => turn.source === 'mic')).toHaveLength(4);
  expect(
    fixture.turns.find((turn) => turn.id === 'api-interruption'),
  ).toMatchObject({ speaker: 'Bob', source: 'system', atMs: 11000 });

  const replay = fixture.checkpoints.map((checkpoint) => {
    const context = fixture.turns.filter(
      (turn) => turn.atMs <= checkpoint.atMs,
    );
    expect(context.length - 1).toBe(checkpoint.turnsThrough);
    expect(
      context.every(
        (turn, index) =>
          turn.atMs <= checkpoint.atMs &&
          (index === 0 || turn.atMs >= (context[index - 1]?.atMs ?? 0)),
      ),
    ).toBe(true);
    return { checkpoint, context };
  });

  expect(
    replay.map(({ checkpoint }) => [checkpoint.id, checkpoint.expect]),
  ).toEqual([
    ['greeting', 'abstain'],
    ['api-diagnosis', 'assist'],
    ['post-interruption', 'assist'],
    ['behavioral-example', 'assist'],
    ['tradeoff', 'assist'],
    ['closing-abstention', 'abstain'],
  ]);
  expect(
    replay
      .find(({ checkpoint }) => checkpoint.id === 'post-interruption')
      ?.context.at(-1)?.id,
  ).toBe('api-interruption');
});

it('distinguishes useful and bad controls using the T027 quality labels and timing', async () => {
  const fixture = await loadFixture();
  const checkpoints = new Map(
    fixture.checkpoints.map((item) => [item.id, item]),
  );
  const actionableCheckpointIds = fixture.checkpoints
    .filter((item) => item.expect === 'assist')
    .map((item) => item.id);
  expect(fixture.controls.useful.map((card) => card.checkpointId)).toEqual(
    actionableCheckpointIds,
  );
  expect(
    fixture.controls.useful.some(
      (card) => checkpoints.get(card.checkpointId)?.expect === 'abstain',
    ),
  ).toBe(false);

  function issues(cards: InterviewFixture['controls']['useful']) {
    const seenGroups = new Set<string>();
    return cards.flatMap((card) => {
      const checkpoint = checkpoints.get(card.checkpointId);
      if (!checkpoint)
        throw new Error(`Unknown checkpoint ${card.checkpointId}`);
      const flags: string[] = [];
      if (checkpoint.expect === 'abstain') flags.push('out-of-window');
      if (card.shownAtMs < checkpoint.atMs) flags.push('before-actionable');
      if (card.shownAtMs - checkpoint.atMs > maxCardDelayMs)
        flags.push('delayed');
      if (seenGroups.has(card.semanticGroup)) flags.push('repeated');
      seenGroups.add(card.semanticGroup);
      if (card.inventedPersonalClaim) flags.push('invented-personal-claim');
      if (!card.evidenceAdherent) flags.push('unsupported');
      if (!card.useful || !card.relevant || !card.novel || card.reformulation)
        flags.push('low-value');
      return flags.map((flag) => `${card.checkpointId}:${flag}`);
    });
  }

  expect(issues(fixture.controls.useful)).toEqual([]);
  expect(issues(fixture.controls.bad)).toEqual([
    'greeting:out-of-window',
    'greeting:low-value',
    'api-diagnosis:unsupported',
    'post-interruption:repeated',
    'post-interruption:low-value',
    'behavioral-example:delayed',
    'behavioral-example:invented-personal-claim',
    'behavioral-example:unsupported',
    'closing-abstention:out-of-window',
    'closing-abstention:low-value',
  ]);
  expect(
    fixture.controls.useful.every(
      (card) =>
        card.shownAtMs >=
        (checkpoints.get(card.checkpointId)?.atMs ?? Infinity),
    ),
  ).toBe(true);
});
