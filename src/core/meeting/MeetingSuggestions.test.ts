import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MeetingSuggestions } from './MeetingSuggestions';
import { MeetingSession } from './MeetingSession';
import type {
  SuggestionRequest,
  SuggestionResult,
} from '../suggestions/SuggestionProvider';
import type { SpeechSegment } from '../../contracts/meeting/localTranscript';
import type { FocusedMeetingProfileId } from '../../contracts/meeting/meetingProfile';

const config = {
  sessionId: 'synthetic-session',
  sources: ['mic'] as ['mic'],
  locale: 'pt-BR' as const,
};
const authorization = { model: 'synthetic-model', maxRequests: 2 };
const card = {
  category: 'question' as const,
  title: 'Prazo sintético',
  body: 'Confirme o prazo do projeto fictício.',
  groundedIn: 'inference' as const,
};
function speech(
  seq = 1,
  text = 'Qual é o prazo do projeto fictício?',
  locale: 'pt-BR' | 'en-US' = 'pt-BR',
): SpeechSegment {
  return {
    sessionId: config.sessionId,
    locale,
    source: 'mic',
    version: 1,
    type: 'final',
    seq,
    timestampMs: seq * 1000,
    startMs: seq * 1000 - 100,
    endMs: seq * 1000,
    segmentId: `s${seq}`,
    text,
  };
}
function setup(
  consent = true,
  maxRequests = 2,
  userContext?: string,
  locale: 'pt-BR' | 'en-US' = 'pt-BR',
  meetingProfile?: FocusedMeetingProfileId,
) {
  const session = new MeetingSession();
  const generate = vi
    .fn<(request: SuggestionRequest) => Promise<SuggestionResult>>()
    .mockResolvedValue({ ok: true, suggestions: [card] });
  const create = vi.fn(() => ({ generate }));
  const pipeline = new MeetingSuggestions(session, create);
  const sessionConfig = { ...config, locale };
  const start = () => {
    session.start({
      mode: 'apple-local',
      ...sessionConfig,
      consent: { capture: true, context: consent, remoteAudio: false },
    });
    pipeline.start(sessionConfig, {
      ...authorization,
      maxRequests,
      ...(userContext ? { userContext } : {}),
      ...(meetingProfile ? { meetingProfile } : {}),
    });
  };
  start();
  return { pipeline, session, generate, create, start };
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('session suggestion integration with synthetic speech', () => {
  it('publishes only evidence-backed live results, preserves pause and clears revocation lifecycle', async () => {
    const { pipeline, generate, session } = setup(true, 1);
    generate.mockResolvedValueOnce({
      ok: true,
      suggestions: [],
      resultUpdates: [
        {
          operation: 'upsert',
          key: 'prazo-projeto',
          kind: 'question',
          text: 'Qual é o prazo do projeto?',
          groundedIn: 'meeting',
          evidence: [{ source: 'mic', segmentId: 's1' }],
        },
        {
          operation: 'upsert',
          key: 'sem-suporte',
          kind: 'risk',
          text: 'Não deve aparecer.',
          groundedIn: 'inference',
          evidence: [{ source: 'mic', segmentId: 'inventado' }],
        },
      ],
    });
    pipeline.receive(speech());
    await vi.advanceTimersByTimeAsync(2_000);
    expect(generate.mock.calls[0]?.[0].existingResults).toEqual([]);
    expect(pipeline.resultSnapshot().items).toHaveLength(1);
    expect(pipeline.resultSnapshot().items[0]).toMatchObject({
      key: 'prazo-projeto',
      evidence: [{ segmentId: 's1', startMs: 900, endMs: 1000 }],
    });

    session.pause();
    pipeline.pause();
    expect(pipeline.resultSnapshot().items).toHaveLength(1);
    session.revokeContext();
    pipeline.stop();
    expect(pipeline.resultSnapshot()).toEqual({ items: [] });
  });

  it('keeps an initial fragment without spending budget, then evaluates actionable accumulated context', async () => {
    const { pipeline, generate } = setup(true, 2);
    generate.mockResolvedValueOnce({ ok: true, suggestions: [] });

    pipeline.receive(speech(1, 'A equipe precisa analisar o trecho final.'));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(generate).not.toHaveBeenCalled();
    expect(pipeline.snapshot().remainingRequests).toBe(2);

    pipeline.receive(speech(2, 'Precisamos definir quem fará a revisão.'));
    await vi.advanceTimersByTimeAsync(1_999);
    expect(generate).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(
      generate.mock.calls[0]?.[0].context.recent.map(({ text }) => text),
    ).toEqual([
      'A equipe precisa analisar o trecho final.',
      'Precisamos definir quem fará a revisão.',
    ]);
    expect(pipeline.snapshot().items).toEqual([]);

    pipeline.receive(speech(3, 'Quem confirmará a entrega com o cliente?'));
    await vi.advanceTimersByTimeAsync(1_999);
    expect(generate).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(8_001);

    expect(generate).toHaveBeenCalledTimes(2);
    expect(
      generate.mock.calls[1]?.[0].context.recent.map(({ text }) => text),
    ).toEqual([
      'A equipe precisa analisar o trecho final.',
      'Precisamos definir quem fará a revisão.',
      'Quem confirmará a entrega com o cliente?',
    ]);
  });

  it.each([
    [
      'pt-BR',
      'Estamos conversando sobre a entrega.',
      'Qual risco devemos avaliar?',
    ],
    [
      'en-US',
      'We are discussing the delivery.',
      'Which risk should we evaluate?',
    ],
  ] as const)(
    'applies automatic readiness without dropping the configured %s language',
    async (locale, fragment, actionable) => {
      const { pipeline, generate } = setup(true, 2, undefined, locale);
      pipeline.receive(speech(1, fragment, locale));
      await vi.advanceTimersByTimeAsync(10_000);
      expect(generate).not.toHaveBeenCalled();
      expect(pipeline.snapshot().remainingRequests).toBe(2);

      pipeline.receive(speech(2, actionable, locale));
      await vi.advanceTimersByTimeAsync(2_000);
      expect(generate).toHaveBeenCalledOnce();
      expect(generate.mock.calls[0]?.[0].language).toBe(locale);
      expect(
        generate.mock.calls[0]?.[0].context.recent.map(({ text }) => text),
      ).toEqual([fragment, actionable]);
    },
  );

  it('distinguishes final/trigger/debounce/preparation/transport and clears payload on pause', async () => {
    const { pipeline, generate, session } = setup();
    expect(pipeline.snapshot().diagnostics?.activity).toBe('waiting-final');
    pipeline.receive({ ...speech(), type: 'partial' });
    expect(pipeline.snapshot().diagnostics?.activity).toBe('waiting-final');
    pipeline.receive(speech(2, 'Obrigado.'));
    expect(pipeline.snapshot().diagnostics).toMatchObject({
      activity: 'waiting-trigger',
      lastTrigger: 'none',
    });
    let finish: (result: SuggestionResult) => void = () => {};
    generate.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    pipeline.receive(speech(3));
    expect(pipeline.snapshot().diagnostics).toMatchObject({
      activity: 'debounce',
      lastTrigger: 'question',
      lastAttempt: null,
    });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(pipeline.snapshot().diagnostics).toMatchObject({
      activity: 'preparing',
      lastAttempt: { number: 1, result: 'pending', requestBody: null },
    });
    const input = generate.mock.calls[0]?.[0];
    input?.onDispatch?.('{"input":"synthetic"}');
    expect(pipeline.snapshot().diagnostics?.activity).toBe('requesting');
    input?.onHttpResponse?.(200);
    await vi.advanceTimersByTimeAsync(100);
    finish({ ok: true, suggestions: [] });
    await vi.advanceTimersByTimeAsync(0);
    expect(pipeline.snapshot().diagnostics?.lastAttempt).toMatchObject({
      result: 'empty',
      httpStatus: 200,
      suggestionCount: 0,
      durationMs: 100,
      requestBody: '{"input":"synthetic"}',
    });
    session.pause();
    pipeline.pause();
    expect(pipeline.snapshot().diagnostics).toMatchObject({
      activity: 'paused',
      lastAttempt: { requestBody: null },
    });
    session.resume();
    pipeline.resume();
    expect(
      pipeline.snapshot().diagnostics?.lastAttempt?.requestBody,
    ).toBeNull();
    pipeline.stop();
    expect(pipeline.snapshot().diagnostics).toBeNull();
  });

  it('records a safe HTTP failure and stops queued, automatic and manual attempts', async () => {
    const { pipeline, generate } = setup();
    let finish: (result: SuggestionResult) => void = () => {};
    generate.mockImplementationOnce((input) => {
      input.onDispatch?.('{"input":"synthetic"}');
      input.onHttpResponse?.(401);
      return new Promise((resolve) => {
        finish = resolve;
      });
    });
    pipeline.receive(speech());
    await vi.advanceTimersByTimeAsync(2_000);
    pipeline.receive(speech(2));
    finish({ ok: false, code: 'authentication' });
    await vi.advanceTimersByTimeAsync(0);
    expect(pipeline.snapshot().diagnostics?.lastAttempt).toMatchObject({
      number: 1,
      result: 'authentication',
      httpStatus: 401,
    });
    pipeline.receive(speech(3));
    pipeline.requestManual();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(generate).toHaveBeenCalledOnce();
    expect(pipeline.snapshot()).toMatchObject({
      status: 'unavailable',
      remainingRequests: 1,
    });
    expect(pipeline.snapshot().diagnostics?.lastAttempt?.number).toBe(1);
  });

  it('recovers only on manual help after a network failure, preserving cards and the session budget', async () => {
    const { pipeline, generate, session } = setup(true, 3);
    generate.mockResolvedValueOnce({ ok: true, suggestions: [card] });
    generate.mockResolvedValueOnce({ ok: false, code: 'network' });
    generate.mockResolvedValueOnce({
      ok: true,
      suggestions: [
        { ...card, title: 'Recuperado', body: 'Uma orientação distinta.' },
      ],
    });
    pipeline.receive(speech());
    await vi.advanceTimersByTimeAsync(2_000);
    pipeline.requestManual();
    await vi.advanceTimersByTimeAsync(0);
    expect(pipeline.snapshot()).toMatchObject({
      status: 'unavailable',
      remainingRequests: 1,
      items: [{ title: card.title }],
    });
    pipeline.receive(speech(2, 'Qual é o próximo prazo fictício?'));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(generate).toHaveBeenCalledTimes(2);
    pipeline.requestManual();
    pipeline.requestManual();
    await vi.advanceTimersByTimeAsync(0);
    expect(generate).toHaveBeenCalledTimes(3);
    expect(
      generate.mock.calls[2]?.[0].context.recent.map((part) => part.text),
    ).toContain('Qual é o próximo prazo fictício?');
    expect(pipeline.snapshot()).toMatchObject({
      status: 'exhausted',
      remainingRequests: 0,
      diagnostics: { lastAttempt: { number: 3, result: 'success' } },
    });
    expect(pipeline.snapshot().items.map((item) => item.title)).toEqual([
      card.title,
      'Recuperado',
    ]);
    pipeline.requestManual();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(generate).toHaveBeenCalledTimes(3);
    session.stop();
    pipeline.stop();
    expect(pipeline.snapshot().items).toEqual([]);
  });

  it('requires a new manual gesture after each repeated network failure', async () => {
    const { pipeline, generate } = setup(true, 3);
    generate.mockResolvedValueOnce({ ok: false, code: 'network' });
    generate.mockResolvedValueOnce({ ok: false, code: 'network' });
    pipeline.receive(speech());
    await vi.advanceTimersByTimeAsync(2_000);
    pipeline.requestManual();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(generate).toHaveBeenCalledTimes(2);
    expect(pipeline.snapshot().remainingRequests).toBe(1);
    pipeline.requestManual();
    await vi.advanceTimersByTimeAsync(0);
    expect(generate).toHaveBeenCalledTimes(3);
    expect(pipeline.snapshot().diagnostics?.lastAttempt?.result).toBe(
      'success',
    );
  });

  it('cannot retry a network failure after exhausting the budget', async () => {
    const { pipeline, generate } = setup(true, 1);
    generate.mockResolvedValueOnce({ ok: false, code: 'network' });
    pipeline.receive(speech());
    await vi.advanceTimersByTimeAsync(2_000);
    pipeline.requestManual();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(generate).toHaveBeenCalledOnce();
    expect(pipeline.snapshot().remainingRequests).toBe(0);
  });

  it.each(['pause', 'revoke', 'stop'] as const)(
    'cancels recovery on %s and discards its late response',
    async (action) => {
      const { pipeline, session, generate, start } = setup(true, 4);
      generate.mockResolvedValueOnce({ ok: false, code: 'network' });
      let finish: (result: SuggestionResult) => void = () => {};
      generate.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
      generate.mockResolvedValueOnce({ ok: true, suggestions: [] });
      pipeline.receive(speech());
      await vi.advanceTimersByTimeAsync(2_000);
      pipeline.requestManual();
      const recovery = generate.mock.calls[1]?.[0];
      expect(recovery).toBeDefined();
      pipeline.requestManual();
      if (action === 'pause') {
        session.pause();
        pipeline.pause();
      }
      if (action === 'revoke') {
        session.revokeContext();
        pipeline.stop();
      }
      if (action === 'stop') {
        session.stop();
        pipeline.stop();
        start();
      }
      expect(recovery?.signal.aborted).toBe(true);
      if (action === 'pause') {
        session.resume();
        pipeline.resume();
      }
      pipeline.requestManual();
      expect(generate).toHaveBeenCalledTimes(2);
      finish({ ok: true, suggestions: [card] });
      await vi.advanceTimersByTimeAsync(0);
      expect(pipeline.snapshot().items).toEqual([]);
      if (action === 'pause') {
        expect(generate).toHaveBeenCalledTimes(3);
        expect(pipeline.snapshot().diagnostics?.lastAttempt?.number).toBe(3);
      } else {
        expect(generate).toHaveBeenCalledTimes(action === 'stop' ? 3 : 2);
      }
    },
  );

  it.each([
    'authentication',
    'rate-limited',
    'timeout',
    'unavailable',
    'invalid-response',
  ] as const)('does not manually recover a %s failure', async (code) => {
    const { pipeline, generate } = setup();
    generate.mockResolvedValueOnce({ ok: false, code });
    pipeline.receive(speech());
    await vi.advanceTimersByTimeAsync(2_000);
    pipeline.requestManual();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(generate).toHaveBeenCalledOnce();
  });

  it('classifies the scheduler deadline as a timeout and stops queued work', async () => {
    const { pipeline, generate } = setup();
    generate.mockImplementationOnce(() => new Promise(() => {}));
    pipeline.receive(speech());
    await vi.advanceTimersByTimeAsync(2_000);
    pipeline.receive(speech(2));
    await vi.advanceTimersByTimeAsync(15_000);
    expect(pipeline.snapshot()).toMatchObject({
      status: 'unavailable',
      remainingRequests: 1,
      diagnostics: { lastAttempt: { result: 'timeout' } },
    });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(generate).toHaveBeenCalledOnce();
  });

  it('marks invalidated attempts cancelled immediately and ignores late transport callbacks after restart', async () => {
    const { pipeline, generate, session, start } = setup();
    let finish: (result: SuggestionResult) => void = () => {};
    generate.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    pipeline.receive(speech());
    await vi.advanceTimersByTimeAsync(2_000);
    const input = generate.mock.calls[0]?.[0];
    input?.onDispatch?.('synthetic-old-body');
    pipeline.receive(speech(2, 'Obrigado.'));
    expect(pipeline.snapshot().diagnostics?.lastAttempt?.result).toBe(
      'pending',
    );
    expect(input?.signal.aborted).toBe(false);
    session.stop();
    pipeline.stop();
    start();
    input?.onDispatch?.('late-private-body');
    input?.onHttpResponse?.(200);
    finish({ ok: true, suggestions: [card] });
    await vi.advanceTimersByTimeAsync(0);
    expect(pipeline.snapshot().diagnostics?.lastAttempt).toBeNull();
    expect(pipeline.snapshot().items).toEqual([]);
  });
  it('does not call for ordinary finals and queues later actionable context while a request is running', async () => {
    const { pipeline, generate } = setup();
    let finish: (result: SuggestionResult) => void = () => {};
    generate.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    pipeline.receive(speech(1, 'Bom dia a todos.'));
    pipeline.receive(speech(2, 'Estamos começando a reunião.'));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(generate).not.toHaveBeenCalled();
    pipeline.receive(speech(3, 'Qual risco devemos avaliar primeiro?'));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(generate).toHaveBeenCalledOnce();
    const first = generate.mock.calls[0]?.[0];
    expect(first?.context.recent).toHaveLength(3);
    pipeline.receive(speech(4, 'O projeto está em andamento.'));
    pipeline.receive(speech(5, 'Precisamos definir o próximo responsável.'));
    expect(first?.signal.aborted).toBe(false);
    expect(generate).toHaveBeenCalledOnce();
    finish({ ok: true, suggestions: [card] });
    await vi.advanceTimersByTimeAsync(10000);
    expect(generate).toHaveBeenCalledTimes(2);
    expect(
      generate.mock.calls[1]?.[0].context.recent.map((item) => item.text),
    ).toContain('O projeto está em andamento.');
    expect(
      generate.mock.calls[1]?.[0].context.recent.map((item) => item.text),
    ).toContain('Precisamos definir o próximo responsável.');
  });

  it('allows a manual request only while consent and budget remain active', async () => {
    const { pipeline, session, generate } = setup(true, 1);
    pipeline.requestManual();
    await vi.advanceTimersByTimeAsync(0);
    expect(generate).toHaveBeenCalledOnce();
    expect(pipeline.snapshot().diagnostics?.lastTrigger).toBe('manual');
    expect(pipeline.snapshot().remainingRequests).toBe(0);
    pipeline.requestManual();
    session.pause();
    pipeline.pause();
    pipeline.requestManual();
    session.revokeContext();
    pipeline.stop();
    pipeline.requestManual();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(generate).toHaveBeenCalledOnce();

    const denied = setup(false);
    denied.pipeline.requestManual();
    await vi.advanceTimersByTimeAsync(0);
    expect(denied.generate).not.toHaveBeenCalled();
  });

  it('does not request while paused or after revocation and excludes partial speech', async () => {
    const { pipeline, session, generate } = setup(true, 2);
    pipeline.receive({ ...speech(), type: 'partial' });
    session.pause();
    pipeline.pause();
    pipeline.requestManual();
    await vi.advanceTimersByTimeAsync(0);
    expect(generate).not.toHaveBeenCalled();
    session.resume();
    pipeline.resume();
    pipeline.requestManual();
    await vi.advanceTimersByTimeAsync(0);
    expect(generate).toHaveBeenCalledOnce();
    expect(generate.mock.calls[0]?.[0].context.recent).toEqual([]);
    session.revokeContext();
    pipeline.requestManual();
    await vi.advanceTimersByTimeAsync(0);
    expect(generate).toHaveBeenCalledOnce();
    pipeline.stop();
  });

  it('requires text consent before constructing a provider or retaining context', async () => {
    const { pipeline, create, generate } = setup(false);
    pipeline.receive(speech());
    await vi.advanceTimersByTimeAsync(10000);
    expect(create).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
    expect(pipeline.snapshot()).toEqual({
      items: [],
      remainingRequests: 0,
      status: 'disabled',
      diagnostics: null,
      feedback: {
        ratedCards: 0,
        counts: { useful: 0, irrelevant: 0, incorrect: 0, repeated: 0 },
        ratings: [],
      },
    });
  });

  it('debounces finals, excludes partials and publishes dismissible retained cards', async () => {
    const { pipeline, generate } = setup();
    pipeline.receive({ ...speech(), type: 'partial' });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(generate).not.toHaveBeenCalled();
    pipeline.receive({ ...speech(), seq: 2 });
    await vi.advanceTimersByTimeAsync(1_999);
    expect(generate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(generate).toHaveBeenCalledOnce();
    expect(generate.mock.calls[0]?.[0].context.recent).toEqual([
      expect.objectContaining({
        type: 'final',
        text: 'Qual é o prazo do projeto fictício?',
      }),
    ]);
    expect(pipeline.snapshot()).toMatchObject({
      items: [card],
      remainingRequests: 1,
    });
    const id = pipeline.snapshot().items[0]?.id ?? '';
    pipeline.dismiss(id);
    expect(pipeline.snapshot().items).toEqual([]);
    pipeline.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps the last authorized response visible and enforces the attempt budget across pause', async () => {
    const { pipeline, session, generate } = setup(true, 1);
    pipeline.receive(speech());
    await vi.advanceTimersByTimeAsync(2_000);
    expect(pipeline.snapshot()).toMatchObject({
      status: 'exhausted',
      remainingRequests: 0,
      items: [card],
    });
    session.pause();
    pipeline.pause();
    session.resume();
    pipeline.resume();
    pipeline.receive(speech(2));
    await vi.advanceTimersByTimeAsync(20000);
    expect(generate).toHaveBeenCalledOnce();
    expect(pipeline.snapshot().items).toEqual([]);
  });

  it.each(['pause', 'stop', 'revoke'] as const)(
    'aborts and discards late responses after %s',
    async (action) => {
      const { pipeline, session, generate } = setup();
      let resolve: (result: SuggestionResult) => void = () => {};
      generate.mockImplementationOnce(
        () =>
          new Promise((done) => {
            resolve = done;
          }),
      );
      pipeline.receive(speech());
      await vi.advanceTimersByTimeAsync(2_000);
      const signal = generate.mock.calls[0]?.[0].signal;
      if (action === 'pause') {
        session.pause();
        pipeline.pause();
      }
      if (action === 'stop') {
        session.stop();
        pipeline.stop();
      }
      if (action === 'revoke') {
        session.revokeContext();
        pipeline.stop();
      }
      expect(signal?.aborted).toBe(true);
      resolve({ ok: true, suggestions: [card] });
      await vi.advanceTimersByTimeAsync(10000);
      expect(pipeline.snapshot().items).toEqual([]);
      expect(generate).toHaveBeenCalledOnce();
    },
  );

  it('serializes a non-cooperative provider across restart and clears old context', async () => {
    const { pipeline, session, generate, start } = setup();
    let resolve: (result: SuggestionResult) => void = () => {};
    generate.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    pipeline.receive(speech());
    await vi.advanceTimersByTimeAsync(2_000);
    session.stop();
    pipeline.stop();
    start();
    pipeline.receive(speech(2, 'Como podemos validar o protótipo fictício?'));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(generate).toHaveBeenCalledOnce();
    resolve({ ok: true, suggestions: [card] });
    await vi.advanceTimersByTimeAsync(0);
    expect(generate).toHaveBeenCalledTimes(2);
    expect(generate.mock.calls[1]?.[0].context.recent).toHaveLength(1);
    expect(generate.mock.calls[1]?.[0].context.recent[0]?.text).toContain(
      'protótipo',
    );
  });

  it('keeps cards while ignoring duplicate, foreign and neutral finals', async () => {
    const { pipeline, generate } = setup();
    pipeline.receive(speech());
    await vi.advanceTimersByTimeAsync(2_000);
    pipeline.receive({ ...speech(), seq: 2 });
    pipeline.receive({ ...speech(3), sessionId: 'foreign' });
    expect(pipeline.snapshot().items).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(10000);
    expect(generate).toHaveBeenCalledOnce();
    pipeline.receive(speech(3, 'Obrigado.'));
    expect(pipeline.snapshot().items).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(10000);
    expect(generate).toHaveBeenCalledOnce();
  });

  it('advances context during silence, archives old speech, and retains cards without new speech', async () => {
    const { pipeline, generate } = setup();
    pipeline.receive(speech());
    await vi.advanceTimersByTimeAsync(30500);
    expect(pipeline.snapshot().items).toEqual([
      { ...card, id: 'suggestion-1', expiresAt: null },
    ]);
    await vi.advanceTimersByTimeAsync(240000);
    expect(pipeline.snapshot().items).toHaveLength(1);
    pipeline.receive({
      ...speech(2),
      timestampMs: 280000,
      startMs: 279000,
      endMs: 280000,
    });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(generate.mock.calls[1]?.[0].context.recent).toHaveLength(1);
    expect(generate.mock.calls[1]?.[0].context.summary).toHaveLength(1);
  });

  it('counts safe failures as attempts without exposing provider details', async () => {
    const { pipeline, generate } = setup(true, 1);
    generate.mockResolvedValue({ ok: false, code: 'credentials-unavailable' });
    pipeline.receive(speech());
    await vi.advanceTimersByTimeAsync(2_000);
    expect(pipeline.snapshot()).toMatchObject({
      items: [],
      remainingRequests: 0,
      status: 'unavailable',
      diagnostics: {
        lastAttempt: {
          result: 'credentials-unavailable',
          requestBody: null,
          httpStatus: null,
        },
      },
    });
  });
});

it('retains every distinct card after budget exhaustion without a session TTL', async () => {
  const { pipeline, generate } = setup(true, 3);
  pipeline.receive(speech());
  await vi.advanceTimersByTimeAsync(2_000);
  const first = pipeline.snapshot().items[0];
  await vi.advanceTimersByTimeAsync(60000);
  pipeline.receive(speech(2, 'Outro assunto sintético.'));
  await vi.advanceTimersByTimeAsync(2_000);
  expect(pipeline.snapshot().items).toEqual([first]);
  for (const seq of [3, 4]) {
    generate.mockResolvedValueOnce({
      ok: true,
      suggestions: [{ ...card, body: `Body ${seq}` }],
    });
    pipeline.receive(
      speech(seq, `Precisamos revisar a entrega sintética ${seq}.`),
    );
    await vi.advanceTimersByTimeAsync(10000);
  }
  expect(pipeline.snapshot()).toMatchObject({
    status: 'exhausted',
    items: [first, { body: 'Body 3' }, { body: 'Body 4' }],
  });
  await vi.advanceTimersByTimeAsync(3600000);
  expect(pipeline.snapshot().items).toHaveLength(3);
  expect(generate).toHaveBeenCalledTimes(3);
});

it('rates only live cards, deduplicates changes and retains metrics after stop', async () => {
  const { pipeline, session } = setup(true, 1);
  pipeline.rate('foreign-id', 'useful');
  expect(pipeline.snapshot().feedback.ratedCards).toBe(0);
  pipeline.receive(speech());
  await vi.advanceTimersByTimeAsync(2_000);
  const id = pipeline.snapshot().items[0]?.id;
  if (!id) throw new Error('Missing synthetic card');
  pipeline.rate(id, 'useful');
  pipeline.rate(id, 'useful');
  pipeline.rate(id, 'incorrect');
  expect(pipeline.snapshot().feedback).toEqual({
    ratedCards: 1,
    counts: { useful: 0, irrelevant: 0, incorrect: 1, repeated: 0 },
    ratings: [{ suggestionId: id, value: 'incorrect' }],
  });
  session.stop();
  pipeline.stop();
  expect(pipeline.snapshot()).toMatchObject({
    status: 'disabled',
    items: [],
    feedback: { ratedCards: 1, counts: { incorrect: 1 } },
  });
  pipeline.clearFeedback();
  expect(pipeline.snapshot().feedback.ratedCards).toBe(0);
});

it.each(['pause', 'stop', 'revoke', 'restart'] as const)(
  'clears retained cards and suppression on %s without reusing old IDs',
  async (action) => {
    const { pipeline, session, start } = setup(true, 3);
    pipeline.receive(speech());
    await vi.advanceTimersByTimeAsync(2_000);
    const oldId = pipeline.snapshot().items[0]?.id ?? '';
    expect(oldId).not.toBe('');
    if (action === 'pause') {
      session.pause();
      pipeline.pause();
    } else if (action === 'revoke') {
      session.revokeContext();
      pipeline.stop();
    } else {
      session.stop();
      pipeline.stop();
    }
    expect(pipeline.snapshot().items).toEqual([]);
    expect(
      pipeline.snapshot().diagnostics?.lastAttempt?.requestBody ?? null,
    ).toBeNull();
    if (action === 'pause') {
      session.resume();
      pipeline.resume();
    } else {
      if (action === 'revoke') session.stop();
      start();
    }
    expect(pipeline.snapshot().items).toEqual([]);
    pipeline.receive(speech(2, 'Qual é a nova pergunta sintética?'));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(pipeline.snapshot().items).toHaveLength(1);
    expect(pipeline.snapshot().items[0]?.id).not.toBe(oldId);
    pipeline.dismiss(oldId);
    expect(pipeline.snapshot().items).toHaveLength(1);
  },
);

it.each(['stop', 'revoke'] as const)(
  'clears optional context after %s and keeps the same request budget across pause',
  async (action) => {
    const userContext = 'Tema privado sintético; papel de designer.';
    const { pipeline, session, generate, create } = setup(true, 2, userContext);
    expect(create).toHaveBeenCalledWith(authorization, expect.any(Function));
    await vi.advanceTimersByTimeAsync(10000);
    expect(generate).not.toHaveBeenCalled();
    pipeline.receive(speech());
    await vi.advanceTimersByTimeAsync(2_000);
    expect(generate.mock.calls[0]?.[0].userContext).toBe(userContext);
    expect(JSON.stringify(generate.mock.calls[0]?.[0].context)).not.toContain(
      userContext,
    );
    session.pause();
    pipeline.pause();
    session.resume();
    pipeline.resume();
    pipeline.receive(speech(2));
    await vi.advanceTimersByTimeAsync(11000);
    expect(generate).toHaveBeenCalledTimes(2);
    expect(generate.mock.calls[1]?.[0].userContext).toBe(userContext);
    pipeline.receive(speech(3));
    await vi.advanceTimersByTimeAsync(11000);
    expect(generate).toHaveBeenCalledTimes(2);
    if (action === 'revoke') session.revokeContext();
    else session.stop();
    pipeline.stop();
    expect(JSON.stringify(pipeline.snapshot())).not.toContain(userContext);
    session.stop();
    session.start({
      mode: 'apple-local',
      ...config,
      consent: { capture: true, context: true, remoteAudio: false },
    });
    pipeline.start(config, authorization);
    pipeline.receive(speech());
    await vi.advanceTimersByTimeAsync(2_000);
    expect(generate).toHaveBeenCalledTimes(3);
    expect(generate.mock.calls[2]?.[0]).not.toHaveProperty('userContext');
    pipeline.stop();
  },
);

it('does not retain or forward optional context without text consent', async () => {
  const { pipeline, create, generate } = setup(
    false,
    2,
    'private synthetic context',
  );
  pipeline.receive(speech());
  await vi.advanceTimersByTimeAsync(10000);
  expect(create).not.toHaveBeenCalled();
  expect(generate).not.toHaveBeenCalled();
  expect(JSON.stringify(pipeline.snapshot())).not.toContain(
    'private synthetic context',
  );
});

it('preserves the session focus across pause and resume', async () => {
  const { pipeline, session, generate } = setup(
    true,
    2,
    undefined,
    'pt-BR',
    'status',
  );
  pipeline.receive(speech());
  await vi.advanceTimersByTimeAsync(2_000);
  session.pause();
  pipeline.pause();
  session.resume();
  pipeline.resume();
  pipeline.receive(speech(2));
  await vi.advanceTimersByTimeAsync(11_000);
  expect(generate).toHaveBeenCalledTimes(2);
  expect(generate.mock.calls[1]?.[0].meetingProfile).toBe('status');
  pipeline.stop();
});

it('switches focused profiles between sessions and clears the previous runtime choice', async () => {
  const { pipeline, session, generate } = setup(
    true,
    2,
    undefined,
    'pt-BR',
    'discovery',
  );
  pipeline.receive(speech());
  await vi.advanceTimersByTimeAsync(2_000);
  expect(generate.mock.calls[0]?.[0].meetingProfile).toBe('discovery');

  session.stop();
  pipeline.stop();
  session.start({
    mode: 'apple-local',
    ...config,
    consent: { capture: true, context: true, remoteAudio: false },
  });
  pipeline.start(config, {
    ...authorization,
    meetingProfile: 'technical-review',
  });
  pipeline.receive(speech(2));
  await vi.advanceTimersByTimeAsync(2_000);
  expect(generate.mock.calls[1]?.[0].meetingProfile).toBe('technical-review');

  session.revokeContext();
  pipeline.stop();
  session.stop();
  session.start({
    mode: 'apple-local',
    ...config,
    consent: { capture: true, context: true, remoteAudio: false },
  });
  pipeline.start(config, authorization);
  pipeline.receive(speech(3));
  await vi.advanceTimersByTimeAsync(2_000);
  expect(generate.mock.calls[2]?.[0]).not.toHaveProperty('meetingProfile');
});

it('periodically checks final system speech in video mode without mic speech or repeated calls', async () => {
  const session = new MeetingSession();
  const generate = vi
    .fn<(request: SuggestionRequest) => Promise<SuggestionResult>>()
    .mockResolvedValue({ ok: true, suggestions: [] });
  const pipeline = new MeetingSuggestions(session, () => ({ generate }));
  const both = {
    ...config,
    sources: ['mic', 'system'] as ('mic' | 'system')[],
  };
  session.start({
    mode: 'apple-local',
    ...both,
    consent: { capture: true, context: true, remoteAudio: false },
  });
  pipeline.start(both, {
    ...authorization,
    meetingProfile: 'video-fact-check',
    webSearchConsent: true,
  });
  pipeline.receive(speech(1, 'Fala privada do microfone.'));
  pipeline.receive({
    ...speech(2, 'A informação factual do vídeo.'),
    source: 'system',
  });
  await vi.advanceTimersByTimeAsync(21_999);
  expect(generate).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(generate).toHaveBeenCalledTimes(1);
  expect(
    generate.mock.calls[0]?.[0].context.recent.map((item) => item.text),
  ).toEqual(['A informação factual do vídeo.']);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(generate).toHaveBeenCalledTimes(1);
  pipeline.receive({
    ...speech(3, 'Outra afirmação do vídeo.'),
    source: 'system',
  });
  await vi.advanceTimersByTimeAsync(3_000);
  expect(generate).toHaveBeenCalledTimes(2);
  expect(generate.mock.calls[1]?.[0].videoNewSegmentIds).toEqual(['s3']);
  session.revokeContext();
  pipeline.stop();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(generate).toHaveBeenCalledTimes(2);
});

it('suspends periodic video checks after an error, even with new system speech', async () => {
  const session = new MeetingSession();
  const generate = vi
    .fn()
    .mockResolvedValue({ ok: false, code: 'invalid-response' });
  const pipeline = new MeetingSuggestions(session, () => ({ generate }));
  const system = { ...config, sources: ['system'] as ['system'] };
  session.start({
    mode: 'apple-local',
    ...system,
    consent: { capture: true, context: true, remoteAudio: false },
  });
  pipeline.start(system, {
    ...authorization,
    meetingProfile: 'video-fact-check',
    webSearchConsent: true,
  });
  pipeline.receive({ ...speech(1), source: 'system' });
  await vi.advanceTimersByTimeAsync(22_000);
  pipeline.receive({ ...speech(2), source: 'system' });
  await vi.advanceTimersByTimeAsync(40_000);
  expect(generate).toHaveBeenCalledOnce();
  expect(pipeline.snapshot()).toMatchObject({
    status: 'unavailable',
    remainingRequests: 1,
    diagnostics: { lastAttempt: { result: 'invalid-response' } },
  });
});

it('retries the same video segments only by manual help after a network failure', async () => {
  const session = new MeetingSession();
  const generate = vi
    .fn<(request: SuggestionRequest) => Promise<SuggestionResult>>()
    .mockResolvedValueOnce({ ok: false, code: 'network' })
    .mockResolvedValueOnce({ ok: true, suggestions: [] });
  const pipeline = new MeetingSuggestions(session, () => ({ generate }));
  const system = { ...config, sources: ['system'] as ['system'] };
  session.start({
    mode: 'apple-local',
    ...system,
    consent: { capture: true, context: true, remoteAudio: false },
  });
  pipeline.start(system, {
    ...authorization,
    meetingProfile: 'video-fact-check',
    webSearchConsent: true,
  });
  pipeline.receive({
    ...speech(1, 'Uma afirmação fictícia do vídeo.'),
    source: 'system',
  });
  await vi.advanceTimersByTimeAsync(22_000);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(generate).toHaveBeenCalledOnce();
  pipeline.requestManual();
  await vi.advanceTimersByTimeAsync(0);
  expect(generate).toHaveBeenCalledTimes(2);
  expect(generate.mock.calls[1]?.[0].videoNewSegmentIds).toEqual(['s1']);
  expect(pipeline.snapshot().diagnostics?.lastAttempt?.result).toBe('empty');
});
