import { describe, expect, it } from 'vitest';
import type { MeetingResultUpdate } from '../../contracts/meeting/meetingResult';
import type { MeetingContext } from './ContextManager';
import { MeetingResultStore } from './MeetingResultStore';

function final(segmentId: string, text: string, startMs: number) {
  return {
    version: 1 as const,
    type: 'final' as const,
    sessionId: 'synthetic',
    source: 'system' as const,
    locale: 'pt-BR' as const,
    seq: startMs + 1,
    timestampMs: startMs + 1000,
    segmentId,
    startMs,
    endMs: startMs + 1000,
    text,
  };
}

const context: MeetingContext = {
  summary: [],
  recent: [
    final('one', 'O tema atual é a entrega.', 0),
    final('two', 'Decidimos lançar na sexta.', 1000),
    final('three', 'Correção: ainda não decidimos a data.', 2000),
  ],
};

function update(
  overrides: Partial<MeetingResultUpdate> = {},
): MeetingResultUpdate {
  return {
    operation: 'upsert',
    key: 'data-lancamento',
    kind: 'decision',
    text: 'Lançar na sexta.',
    groundedIn: 'meeting',
    evidence: [{ source: 'system', segmentId: 'two' }],
    ...overrides,
  };
}

describe('evidence-checked live result state', () => {
  it('handles absent, revised, contradicted and removed content deterministically', () => {
    const store = new MeetingResultStore();
    store.apply([], context);
    expect(store.snapshot()).toEqual({ items: [] });

    store.apply(
      [
        update(),
        update({
          key: 'tema-entrega',
          kind: 'topic',
          text: 'Entrega',
          evidence: [{ source: 'system', segmentId: 'one' }],
        }),
        update({
          key: 'sem-evidencia',
          kind: 'risk',
          text: 'Não deve entrar.',
          groundedIn: 'inference',
          evidence: [{ source: 'system', segmentId: 'inventado' }],
        }),
      ],
      context,
    );
    expect(store.snapshot().items.map(({ key }) => key)).toEqual([
      'tema-entrega',
      'data-lancamento',
    ]);
    expect(store.snapshot().items[1]?.evidence[0]).toMatchObject({
      text: 'Decidimos lançar na sexta.',
      startMs: 1000,
      endMs: 2000,
    });

    store.apply(
      [
        update({
          text: 'A data de lançamento está em aberto.',
          kind: 'question',
          groundedIn: 'meeting',
          evidence: [{ source: 'system', segmentId: 'three' }],
        }),
      ],
      context,
    );
    expect(store.snapshot().items[1]?.text).toBe('Lançar na sexta.');

    store.apply(
      [
        update({
          operation: 'remove',
          text: '',
          evidence: [{ source: 'system', segmentId: 'two' }],
        }),
        update({
          operation: 'remove',
          text: '',
          groundedIn: 'inference',
          evidence: [{ source: 'system', segmentId: 'three' }],
        }),
      ],
      context,
    );
    expect(store.snapshot().items[1]?.text).toBe('Lançar na sexta.');

    store.apply(
      [
        update({
          operation: 'remove',
          text: '',
          evidence: [{ source: 'system', segmentId: 'three' }],
        }),
      ],
      context,
    );
    expect(store.snapshot().items.map(({ key }) => key)).toEqual([
      'tema-entrega',
    ]);
  });

  it('replaces the current topic, corrects the same key and clears locally', () => {
    const store = new MeetingResultStore();
    store.apply(
      [
        update({
          key: 'tema-a',
          kind: 'topic',
          text: 'Entrega',
          evidence: [{ source: 'system', segmentId: 'one' }],
        }),
      ],
      context,
    );
    store.apply(
      [
        update({
          key: 'tema-b',
          kind: 'topic',
          text: 'Data de lançamento',
          groundedIn: 'inference',
          evidence: [{ source: 'system', segmentId: 'three' }],
        }),
      ],
      context,
    );
    expect(store.snapshot().items).toHaveLength(1);
    expect(store.snapshot().items[0]).toMatchObject({
      key: 'tema-b',
      groundedIn: 'inference',
    });
    store.clear();
    expect(store.snapshot()).toEqual({ items: [] });
  });

  it('versions review actions so concurrent and stale edits cannot win', () => {
    const store = new MeetingResultStore();
    store.apply([update()], context);
    const original = store.snapshot().items[0];
    if (!original) throw new Error('Missing synthetic result');
    expect(original.revision).toBe(1);

    expect(
      store.review({
        key: original.key,
        revision: original.revision,
        operation: 'confirm',
      }),
    ).toBe(true);
    expect(store.snapshot().items[0]).toMatchObject({
      revision: 2,
      reviewStatus: 'confirmed',
    });
    expect(
      store.review({
        key: original.key,
        revision: original.revision,
        operation: 'dismiss',
      }),
    ).toBe(false);

    expect(
      store.review({
        key: original.key,
        revision: 2,
        operation: 'correct',
        text: 'A data ainda não foi definida.',
      }),
    ).toBe(true);
    expect(store.snapshot().items[0]).toMatchObject({
      revision: 3,
      reviewStatus: 'corrected',
      correctedText: 'A data ainda não foi definida.',
    });
    expect(
      store.review({
        key: original.key,
        revision: 2,
        operation: 'confirm',
      }),
    ).toBe(false);
  });

  it('preserves human corrections for unchanged evidence, then reopens changed proposals', () => {
    const store = new MeetingResultStore();
    store.apply([update()], context);
    const item = store.snapshot().items[0];
    if (!item) throw new Error('Missing synthetic result');
    expect(
      store.review({
        key: item.key,
        revision: item.revision,
        operation: 'correct',
        text: 'Prazo ainda não confirmado.',
      }),
    ).toBe(true);

    store.apply([update()], context);
    expect(store.snapshot().items[0]).toMatchObject({
      reviewStatus: 'corrected',
      correctedText: 'Prazo ainda não confirmado.',
      revision: 2,
    });

    store.apply(
      [
        update({
          text: 'A data foi adiada para segunda-feira.',
          evidence: [{ source: 'system', segmentId: 'three' }],
        }),
      ],
      context,
    );
    expect(store.snapshot().items[0]).toMatchObject({
      text: 'A data foi adiada para segunda-feira.',
      revision: 3,
      reviewStatus: 'pending',
    });
    expect(store.snapshot().items[0]).not.toHaveProperty('correctedText');
  });

  it('invalidates results tied to removed speech and rejects duplicate claims', () => {
    const store = new MeetingResultStore();
    store.apply(
      [
        update(),
        update({
          key: 'prazo-repetido',
          text: '  LANÇAR   NA SEXTA. ',
          evidence: [{ source: 'system', segmentId: 'three' }],
        }),
      ],
      context,
    );
    expect(store.snapshot().items).toHaveLength(1);
    const item = store.snapshot().items[0];
    if (!item) throw new Error('Missing synthetic result');

    store.removeEvidence([{ source: 'system', segmentId: 'two' }]);
    expect(store.snapshot()).toEqual({ items: [] });
    expect(
      store.review({
        key: item.key,
        revision: item.revision,
        operation: 'confirm',
      }),
    ).toBe(false);

    store.apply([update()], context);
    expect(store.snapshot().items[0]?.revision).toBeGreaterThan(item.revision);
  });
});
