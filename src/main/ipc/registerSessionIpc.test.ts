import { OpenAISuggestionProvider } from '../../infrastructure/ai/OpenAISuggestionProvider';
import type { SuggestionProviderFactory } from '../../core/meeting/MeetingSuggestions';
import type { SuggestionProvider } from '../../core/suggestions/SuggestionProvider';
import { cleanupSessions } from '../app/sessionCleanup';
// @vitest-environment node
import type { BrowserWindow } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionRequest } from '../../contracts/ipc/session';
import {
  parseSessionResult,
  SESSION_CHANNEL,
} from '../../contracts/ipc/session';
import { emptyDemo } from '../../contracts/meeting/demo';
import { AppleNativeTranscriptionError } from '../../infrastructure/transcription/apple/AppleNativeTranscriptionProvider';
import type {
  CopyFormat,
  SessionCopyReview,
} from '../../contracts/meeting/sessionCopy';
import type { ReplayArchive } from '../../core/meeting/SessionReplay';
import type { SpeechSegment } from '../../contracts/meeting/localTranscript';
import type { TranscriptionProvider } from '../../core/transcription/TranscriptionProvider';
import { registerSessionIpc } from './registerSessionIpc';
import { VISUAL_CHANNEL } from '../../contracts/ipc/visualReview';
import type { SelectableWindow } from '../../infrastructure/windowCapture/selectWindow';
import type { SuggestionFeedbackExport } from '../../contracts/meeting/suggestionFeedback';

const mocks = vi.hoisted(() => ({
  handle:
    vi.fn<
      (channel: string, listener: (...args: unknown[]) => unknown) => void
    >(),
  removeHandler: vi.fn(),
}));
vi.mock('electron', () => ({
  ipcMain: mocks,
  nativeImage: {
    createFromBuffer: () => ({
      getSize: () => ({ width: 1, height: 1 }),
      isEmpty: () => false,
      toBitmap: () => Buffer.from([3, 2, 1, 255]),
    }),
  },
}));

const startMock = vi.fn<TranscriptionProvider['start']>(() =>
  Promise.resolve(),
);
const pauseMock = vi.fn<TranscriptionProvider['pause']>(() =>
  Promise.resolve(),
);
const resumeMock = vi.fn<TranscriptionProvider['resume']>(() =>
  Promise.resolve(),
);
const stopMock = vi.fn<TranscriptionProvider['stop']>(() => Promise.resolve());
const provider: TranscriptionProvider = {
  start: startMock,
  pause: pauseMock,
  resume: resumeMock,
  stop: stopMock,
};
const createAppleProvider = vi.fn(() => Promise.resolve(provider));
const requestMicrophoneAccess = vi.fn(() => Promise.resolve(true));
const exportSuggestionFeedback = vi.fn<
  (feedback: SuggestionFeedbackExport) => Promise<void>
>(() => Promise.resolve());
const saveSessionCopy = vi.fn<
  (format: CopyFormat, getContent: () => string | undefined) => Promise<boolean>
>(() => Promise.resolve(false));
const demoStart = {
  version: 15,
  action: 'start',
  options: {
    mode: 'demo',
    consent: { capture: false, context: false, remoteAudio: false },
  },
} satisfies SessionRequest;
const appleStart = {
  version: 15,
  action: 'start',
  options: {
    mode: 'apple-local',
    consent: { capture: true, context: false, remoteAudio: false },
    locale: 'pt-BR',
    sources: ['mic', 'system'],
  },
} satisfies SessionRequest;

function setup(
  platform: NodeJS.Platform = 'darwin',
  createSuggestionProvider?: SuggestionProviderFactory,
  openCitation?: (url: string) => Promise<void>,
  captureWindow?: (signal: AbortSignal) => Promise<Buffer>,
  visual?: {
    listVisualWindows: (signal: AbortSignal) => Promise<SelectableWindow[]>;
    captureVisualWindow: (
      target: SelectableWindow,
      signal: AbortSignal,
    ) => Promise<Buffer>;
  },
) {
  const frame = { url: 'file:///renderer.html' };
  const window = {
    isDestroyed: () => false,
    webContents: {
      mainFrame: frame,
      send: vi.fn(),
      on: vi.fn<(event: string, callback: () => void) => void>(),
    },
    once: vi.fn<(event: string, callback: () => void) => void>(),
  };
  const archiveSessionCopy = vi
    .fn<(review: SessionCopyReview, replay?: ReplayArchive) => Promise<void>>()
    .mockResolvedValue(undefined);
  const controls = registerSessionIpc(
    window as unknown as BrowserWindow,
    frame.url,
    {
      platform,
      createSuggestionProvider,
      createAppleProvider,
      requestMicrophoneAccess,
      exportSuggestionFeedback,
      archiveSessionCopy,
      saveSessionCopy,
      openCitation,
      captureWindow,
      ...visual,
    },
  );
  const listener = mocks.handle.mock.calls.at(-1)?.[1];
  if (!listener) throw new Error('Missing handler');
  const event = { sender: window.webContents, senderFrame: frame };
  return {
    window,
    controls,
    archiveSessionCopy,
    event,
    listener,
    visualCall: (request: unknown) => {
      const handler = mocks.handle.mock.calls
        .slice()
        .reverse()
        .find(([channel]) => channel === VISUAL_CHANNEL)?.[1];
      if (!handler) throw new Error('Missing visual handler');
      return handler(event, request);
    },
    call: (request: unknown) => listener(event, request),
  };
}

async function read(call: (request: unknown) => unknown) {
  return parseSessionResult(await call({ version: 15, action: 'read' }));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('session main boundary and provider selection', () => {
  it('validates selection and discards capture arriving after pause, revoke, stop, reload or close', async () => {
    for (const action of [
      'pause',
      'revoke-visual-shortcut',
      'stop',
      'reload',
      'close',
    ] as const) {
      let complete: (value: Buffer) => void = () => {};
      let capturedSignal: AbortSignal | undefined;
      const target = { id: 42, owner: 1234, label: 'Janela sintética' };
      const listVisualWindows = vi.fn().mockResolvedValue([target]);
      const captureVisualWindow = vi.fn(
        (_target: SelectableWindow, signal: AbortSignal) => {
          capturedSignal = signal;
          return new Promise<Buffer>((resolve) => {
            complete = resolve;
          });
        },
      );
      const { call, visualCall, window } = setup(
        'darwin',
        undefined,
        undefined,
        undefined,
        { listVisualWindows, captureVisualWindow },
      );
      expect(await visualCall({ version: 1, action: 'list' })).toMatchObject({
        ok: false,
      });
      await call({
        ...appleStart,
        options: { ...appleStart.options, visualShortcut: true },
      });
      const listed = (await visualCall({ version: 1, action: 'list' })) as {
        ok: true;
        windows: { token: string }[];
      };
      expect(listed.ok).toBe(true);
      expect(
        await visualCall({
          version: 1,
          action: 'capture',
          token: '00000000-0000-0000-0000-000000000000',
        }),
      ).toMatchObject({ ok: false });
      const pending = visualCall({
        version: 1,
        action: 'capture',
        token: listed.windows[0]?.token ?? '',
      });
      if (action === 'reload') {
        const reload = window.webContents.on.mock.calls.find(
          ([name]) => name === 'did-start-loading',
        )?.[1];
        reload?.();
      } else if (action === 'close') {
        const close = window.once.mock.calls.find(
          ([name]) => name === 'closed',
        )?.[1];
        close?.();
      } else await call({ version: 15, action });
      expect(capturedSignal?.aborted).toBe(true);
      const bytes = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ioAAAAASUVORK5CYII=',
        'base64',
      );
      complete(bytes);
      expect(await pending).toMatchObject({ ok: false });
      expect(bytes.every((byte) => byte === 0)).toBe(true);
      expect(window.webContents.send).toHaveBeenCalledWith(
        'meeting-copilot:visual-invalidated',
      );
    }
  });

  it('serializes shortcut capture with review and waits for cancelled work to settle', async () => {
    let finishShortcut: (pixels: Buffer) => void = () => {};
    let finishList: (items: SelectableWindow[]) => void = () => {};
    const target = { id: 42, owner: 1234, label: 'Janela sintética' };
    const captureWindow = vi.fn(
      () =>
        new Promise<Buffer>((resolve) => {
          finishShortcut = resolve;
        }),
    );
    const listVisualWindows = vi.fn(
      () =>
        new Promise<SelectableWindow[]>((resolve) => {
          finishList = resolve;
        }),
    );
    const { call, controls, visualCall } = setup(
      'darwin',
      undefined,
      undefined,
      captureWindow,
      {
        listVisualWindows,
        captureVisualWindow: () => Promise.reject(new Error('unexpected')),
      },
    );
    await call({
      ...appleStart,
      options: { ...appleStart.options, visualShortcut: true },
    });
    const shortcut = controls.captureForShortcut();
    expect(await visualCall({ version: 1, action: 'list' })).toMatchObject({
      ok: false,
    });
    finishShortcut(Buffer.from([1]));
    const pixels = await shortcut;
    pixels?.fill(0);
    const list = visualCall({ version: 1, action: 'list' });
    expect(await controls.captureForShortcut()).toBeUndefined();
    await visualCall({ version: 1, action: 'cancel' });
    expect(await visualCall({ version: 1, action: 'list' })).toMatchObject({
      ok: false,
    });
    expect(await controls.captureForShortcut()).toBeUndefined();
    finishList([target]);
    expect(await list).toMatchObject({ ok: false });
    const secondList = visualCall({ version: 1, action: 'list' });
    finishList([target]);
    expect(await secondList).toMatchObject({ ok: true });
    expect(await controls.captureForShortcut()).toBeUndefined();
    await visualCall({ version: 1, action: 'cancel' });
    expect(captureWindow).toHaveBeenCalledOnce();
  });

  it('returns only a chosen window as RGBA and consumes its one-use token', async () => {
    const bytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ioAAAAASUVORK5CYII=',
      'base64',
    );
    const target = { id: 42, owner: 1234, label: 'Janela sintética' };
    const captureVisualWindow = vi.fn().mockResolvedValue(bytes);
    const shortcutCapture = vi.fn().mockResolvedValue(Buffer.from([1]));
    const { call, visualCall, controls } = setup(
      'darwin',
      undefined,
      undefined,
      shortcutCapture,
      {
        listVisualWindows: () => Promise.resolve([target]),
        captureVisualWindow,
      },
    );
    await call({
      ...appleStart,
      options: { ...appleStart.options, visualShortcut: true },
    });
    const listed = (await visualCall({ version: 1, action: 'list' })) as {
      windows: { token: string }[];
    };
    const token = listed.windows[0]?.token ?? '';
    expect(
      await visualCall({ version: 1, action: 'capture', token }),
    ).toMatchObject({
      ok: true,
      kind: 'image',
      pixels: Buffer.from([1, 2, 3, 255]),
    });
    expect(captureVisualWindow).toHaveBeenCalledWith(
      target,
      expect.any(AbortSignal),
    );
    expect(bytes.every((byte) => byte === 0)).toBe(true);
    expect(await controls.captureForShortcut()).toBeUndefined();
    expect(shortcutCapture).not.toHaveBeenCalled();
    await visualCall({ version: 1, action: 'cancel' });
    const shortcutImage = await controls.captureForShortcut();
    expect(shortcutCapture).toHaveBeenCalledOnce();
    shortcutImage?.fill(0);
    expect(
      await visualCall({ version: 1, action: 'capture', token }),
    ).toMatchObject({ ok: false });
  });

  it('cancels a local visual capture on revocation and suppresses its late pixels', async () => {
    let complete: (pixels: Buffer) => void = () => {};
    let signal: AbortSignal | undefined;
    const transport = vi.fn((current: AbortSignal) => {
      signal = current;
      return new Promise<Buffer>((resolve) => {
        complete = resolve;
      });
    });
    const { call, controls } = setup('darwin', undefined, undefined, transport);
    expect(await controls.captureForShortcut()).toBeUndefined();
    await call({
      ...appleStart,
      options: { ...appleStart.options, visualShortcut: true },
    });
    const pending = controls.captureForShortcut();
    await call({ version: 15, action: 'revoke-visual-shortcut' });
    expect(signal?.aborted).toBe(true);
    const pixels = Buffer.from([1, 2, 3]);
    complete(pixels);
    expect(await pending).toBeUndefined();
    expect([...pixels]).toEqual([0, 0, 0]);
    expect(await controls.captureForShortcut()).toBeUndefined();
    expect(transport).toHaveBeenCalledOnce();
  });
  it('accepts and revokes visual authorization only for the current local session', async () => {
    const { call } = setup();
    expect(
      await call({
        ...appleStart,
        options: { ...appleStart.options, visualShortcut: true },
      }),
    ).toMatchObject({ ok: true, session: { visualShortcut: true } });
    expect(
      await call({ version: 15, action: 'revoke-visual-shortcut' }),
    ).toMatchObject({ ok: true, session: { phase: 'running' } });
    const revoked = await read(call);
    expect(revoked.ok && revoked.session.visualShortcut).toBeUndefined();
    await call({ version: 15, action: 'stop' });
    await call(appleStart);
    const restarted = await read(call);
    expect(restarted.ok && restarted.session.visualShortcut).toBeUndefined();
  });
  it('controls an active offline session through shortcuts and ignores idle actions', async () => {
    const { call, controls } = setup();
    await controls.shortcut('pause');
    expect(await read(call)).toMatchObject({ session: { phase: 'idle' } });
    await call(demoStart);
    await controls.shortcut('pause');
    expect(await read(call)).toMatchObject({ session: { phase: 'paused' } });
    await controls.shortcut('pause');
    expect(await read(call)).toMatchObject({ session: { phase: 'running' } });
    await controls.shortcut('help');
    await controls.shortcut('stop');
    expect(await read(call)).toMatchObject({ session: { phase: 'stopped' } });
  });

  it('does not overlap a shortcut resume with an IPC pause in progress', async () => {
    let finishPause: () => void = () => {};
    pauseMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishPause = resolve;
        }),
    );
    const { call, controls } = setup();
    await call(appleStart);
    const pausing = call({ version: 15, action: 'pause' });
    await controls.shortcut('pause');
    expect(resumeMock).not.toHaveBeenCalled();
    await controls.shortcut('stop');
    finishPause();
    await pausing;
    expect(await read(call)).toMatchObject({ session: { phase: 'stopped' } });
  });

  it('keeps deterministic DEMO playback and cleanup available', async () => {
    const { call } = setup();
    await call(demoStart);
    vi.advanceTimersByTime(5000);
    expect(await read(call)).toMatchObject({
      ok: true,
      demo: { transcript: { sequence: 2, source: 'system' }, suggestions: [] },
    });
    await call({ version: 15, action: 'pause' });
    const paused = await read(call);
    vi.advanceTimersByTime(10000);
    expect(await read(call)).toEqual(paused);
    await call({ version: 15, action: 'resume' });
    await call({ version: 15, action: 'stop' });
    expect(await read(call)).toMatchObject({
      ok: true,
      session: { phase: 'stopped', mode: 'demo' },
      demo: emptyDemo(),
      local: null,
    });
    expect(createAppleProvider).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('starts the selected Apple provider only with capture consent and controls its lifecycle', async () => {
    const { call } = setup();
    expect(parseSessionResult(await call(appleStart))).toMatchObject({
      ok: true,
      session: { phase: 'running', mode: 'apple-local' },
    });
    expect(requestMicrophoneAccess).toHaveBeenCalledOnce();
    const startCall = startMock.mock.calls.at(0);
    expect(startMock.mock.calls).toHaveLength(1);
    expect(startCall?.[0]).toMatchObject({
      locale: 'pt-BR',
      sources: ['mic', 'system'],
    });
    expect(startCall?.[0].sessionId).toMatch(/^[a-f0-9]{32}$/);
    expect(startCall?.[1]).toEqual(expect.any(Function));
    expect(startCall?.[2]).toBeInstanceOf(AbortSignal);
    await call({ version: 15, action: 'pause' });
    expect(pauseMock.mock.calls).toHaveLength(1);
    expect(await read(call)).toMatchObject({
      ok: true,
      session: { phase: 'paused', mode: 'apple-local' },
    });
    await call({ version: 15, action: 'resume' });
    expect(resumeMock.mock.calls).toHaveLength(1);
    await call({ version: 15, action: 'stop' });
    expect(stopMock.mock.calls).toHaveLength(1);
    expect(await read(call)).toMatchObject({
      ok: true,
      session: {
        phase: 'stopped',
        mode: 'apple-local',
        consent: { capture: false, remoteAudio: false },
      },
    });
  });

  it('requests microphone access in the authorized main process before creating the helper', async () => {
    const { call } = setup();
    requestMicrophoneAccess.mockResolvedValueOnce(false);
    expect(await call(appleStart)).toMatchObject({
      ok: false,
      code: 'CAPTURE_PERMISSION_REQUIRED',
    });
    expect(createAppleProvider).not.toHaveBeenCalled();
    expect(startMock.mock.calls).toHaveLength(0);
  });

  it('rejects missing consent, non-Mac local capture and deferred remote STT before provider creation', async () => {
    const { call } = setup('linux');
    const noConsent = {
      ...appleStart,
      options: {
        ...appleStart.options,
        consent: { ...appleStart.options.consent, capture: false },
      },
    };
    expect(await call(noConsent)).toMatchObject({
      ok: false,
      code: 'CAPTURE_CONSENT_REQUIRED',
    });
    expect(await call(appleStart)).toMatchObject({
      ok: false,
      code: 'TRANSCRIPTION_UNAVAILABLE',
    });
    expect(
      await call({
        version: 15,
        action: 'start',
        options: {
          mode: 'openai-stt',
          consent: { capture: true, context: false, remoteAudio: true },
        },
      }),
    ).toMatchObject({ ok: false, code: 'REMOTE_STT_DEFERRED' });
    expect(createAppleProvider).not.toHaveBeenCalled();
  });

  it('maps native permission, asset and locale failures to safe UI codes and clears consent', async () => {
    const { call } = setup();
    startMock.mockRejectedValueOnce(
      new AppleNativeTranscriptionError('assets-unavailable'),
    );
    expect(await call(appleStart)).toMatchObject({
      ok: false,
      code: 'TRANSCRIPTION_ASSETS_UNAVAILABLE',
    });
    expect(await read(call)).toMatchObject({
      ok: true,
      session: {
        phase: 'stopped',
        mode: 'apple-local',
        consent: { capture: false, remoteAudio: false },
      },
    });
    expect(stopMock.mock.calls).toHaveLength(1);
  });

  it('preserves a native permission error emitted during startup', async () => {
    const { call } = setup();
    startMock.mockImplementationOnce((config, onEvent) => {
      onEvent({
        version: 1,
        sessionId: config.sessionId,
        source: 'mic',
        locale: config.locale,
        seq: 1,
        timestampMs: 0,
        type: 'error',
        code: 'permission-denied',
      });
      return Promise.reject(
        new AppleNativeTranscriptionError('permission-denied'),
      );
    });

    expect(await call(appleStart)).toMatchObject({
      ok: false,
      code: 'CAPTURE_PERMISSION_REQUIRED',
    });
    expect(await read(call)).toMatchObject({
      ok: true,
      session: {
        phase: 'stopped',
        mode: 'apple-local',
        consent: { capture: false },
      },
    });
    expect(stopMock.mock.calls).toHaveLength(1);
  });

  it('rejects unauthorized frames and stops a local helper on renderer close', async () => {
    const { call, event, listener, window } = setup();
    expect(await listener({ ...event, sender: {} }, appleStart)).toMatchObject({
      ok: false,
      code: 'FORBIDDEN',
    });
    await call(appleStart);
    window.once.mock.calls[0]?.[1]();
    await vi.waitFor(() => expect(stopMock.mock.calls).toHaveLength(1));
    expect(mocks.removeHandler).toHaveBeenCalledWith(SESSION_CHANNEL);
    expect(await read(call)).toMatchObject({
      ok: true,
      session: { phase: 'stopped', consent: { capture: false } },
    });
  });
});

describe('local transcript delivery', () => {
  it('delivers time-ordered reconciled speech through the session IPC response', async () => {
    const { call } = setup();
    await call(appleStart);
    const start = startMock.mock.calls.at(-1);
    if (!start) throw new Error('Missing provider start');
    const [config, emit] = start;
    const final: SpeechSegment = {
      version: 1,
      sessionId: config.sessionId,
      source: 'system',
      locale: config.locale,
      seq: 1,
      timestampMs: 5000,
      type: 'final',
      segmentId: 'system-final',
      startMs: 1000,
      endMs: 2000,
      text: 'Precisamos revisar o plano de entrega.',
    };
    emit({
      ...final,
      source: 'mic',
      type: 'partial',
      segmentId: 'draft',
      startMs: 1100,
    });
    emit({ ...final, source: 'mic', seq: 2, segmentId: 'mic-final' });
    emit(final);
    emit({
      ...final,
      source: 'mic',
      seq: 3,
      type: 'partial',
      segmentId: 'pause-draft',
      startMs: 3000,
      endMs: 4000,
    });
    const result = await read(call);
    expect(
      result.ok && result.local?.segments.map((segment) => segment.segmentId),
    ).toEqual(['system-final', 'pause-draft']);
    emit({
      version: 1,
      sessionId: config.sessionId,
      source: 'mic',
      locale: config.locale,
      seq: 10,
      timestampMs: 11_000,
      type: 'status',
      state: 'paused',
    });
    const paused = await read(call);
    expect(
      paused.ok && paused.local?.segments.map((segment) => segment.segmentId),
    ).toEqual(['system-final']);
  });

  it('delivers both sources, ignores paused/late speech and retains only a safe native error on failure', async () => {
    const { call } = setup();
    await call(appleStart);
    const start = startMock.mock.calls.at(-1);
    if (!start) throw new Error('Missing provider start');
    const [config, emit] = start;
    const speech = {
      version: 1 as const,
      sessionId: config.sessionId,
      source: 'mic' as const,
      locale: config.locale,
      seq: 1,
      timestampMs: 100,
      type: 'final' as const,
      segmentId: 'segment',
      startMs: 0,
      endMs: 100,
      text: 'Conteúdo sintético',
    };
    emit(speech);
    emit({ ...speech, source: 'system' });
    expect(await read(call)).toMatchObject({
      local: { segments: [speech, { ...speech, source: 'system' }] },
    });
    await call({ version: 15, action: 'pause' });
    emit({ ...speech, seq: 2, segmentId: 'paused' });
    const paused = await read(call);
    expect(paused.ok && paused.local?.segments).toHaveLength(2);
    await call({ version: 15, action: 'resume' });
    emit({
      version: 1,
      sessionId: config.sessionId,
      source: 'mic',
      locale: config.locale,
      seq: 3,
      timestampMs: 200,
      type: 'error',
      code: 'capture-failed',
    });
    expect(await read(call)).toMatchObject({
      session: { phase: 'stopped' },
      local: {
        segments: [],
        channels: [{ type: 'error', code: 'capture-failed' }],
      },
    });
    emit({ ...speech, seq: 4 });
    expect(await read(call)).toMatchObject({ local: { segments: [] } });
    await call({ version: 15, action: 'stop' });
    expect(await read(call)).toMatchObject({ local: null });
    await call(appleStart);
    emit({ ...speech, seq: 5 });
    expect(await read(call)).toMatchObject({ local: { segments: [] } });
  });

  it('shows transport failure after start and clears content on reload', async () => {
    const { call, window } = setup();
    await call(appleStart);
    startMock.mock.calls.at(-1)?.[3]?.();
    expect(await read(call)).toMatchObject({
      session: { phase: 'stopped' },
      local: { failed: true, segments: [] },
    });
    window.webContents.on.mock.calls.find(
      ([name]) => name === 'did-start-loading',
    )?.[1]();
    expect(await read(call)).toMatchObject({ local: null });
  });
});

it('does not revive a stopped session when provider creation completes late', async () => {
  let resolveProvider: (value: TranscriptionProvider) => void = () => {};
  createAppleProvider.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveProvider = resolve;
      }),
  );
  const { call } = setup();
  const starting = call(appleStart);
  await vi.waitFor(() => expect(createAppleProvider).toHaveBeenCalledOnce());
  await call({ version: 15, action: 'stop' });
  resolveProvider(provider);
  expect(await starting).toMatchObject({
    ok: false,
    code: 'TRANSCRIPTION_START_FAILED',
  });
  expect(startMock).not.toHaveBeenCalled();
  expect(await read(call)).toMatchObject({
    session: { phase: 'stopped' },
    local: null,
  });
});

const withSuggestions = {
  ...appleStart,
  options: {
    ...appleStart.options,
    consent: { capture: true, context: true, remoteAudio: false },
    suggestions: {
      model: 'synthetic-model',
      maxRequests: 1,
      userContext: 'T053 contexto sintético: esclarecer riscos como designer.',
      meetingProfile: 'technical-review',
    },
  },
};

it('routes manual help through active consent and the session budget', async () => {
  const generate = vi.fn().mockResolvedValue({ ok: true, suggestions: [] });
  const { call, controls } = setup('darwin', () => ({ generate }));
  await controls.shortcut('help');
  await call(withSuggestions);
  await controls.shortcut('pause');
  await controls.shortcut('help');
  await vi.advanceTimersByTimeAsync(0);
  expect(generate).not.toHaveBeenCalled();
  await controls.shortcut('pause');
  await controls.shortcut('help');
  await vi.advanceTimersByTimeAsync(0);
  expect(generate).toHaveBeenCalledOnce();
  await controls.shortcut('help');
  await vi.advanceTimersByTimeAsync(0);
  expect(generate).toHaveBeenCalledOnce();
  expect(await read(call)).toMatchObject({
    suggestions: {
      remainingRequests: 0,
      diagnostics: { lastTrigger: 'manual' },
    },
  });
  await controls.shortcut('stop');
});

const replayStart = {
  ...withSuggestions,
  options: {
    ...withSuggestions.options,
    prepareCopy: true,
    prepareReplay: true,
  },
} as const;

it('rejects replay without either the ordinary copy or suggestion consent', async () => {
  const { call } = setup();
  for (const request of [
    {
      ...withSuggestions,
      options: { ...withSuggestions.options, prepareReplay: true },
    },
    {
      ...appleStart,
      options: {
        ...appleStart.options,
        prepareCopy: true,
        prepareReplay: true,
      },
    },
  ]) {
    expect(await call(request)).toMatchObject({
      ok: false,
      code: 'INVALID_REQUEST',
    });
  }
  expect(startMock).not.toHaveBeenCalled();
});

it.each(['enabled', 'disabled', 'revoked', 'discarded', 'cleared'] as const)(
  'archives only allowed replay data when the collection is %s',
  async (policy) => {
    const body = JSON.stringify({
      instructions: 'Prompt fictício.',
      input: 'Entrada efetiva.',
    });
    const { call, controls, archiveSessionCopy } = setup('darwin', () => ({
      generate: ({ onDispatch, onHttpResponse }) => {
        onDispatch?.(body);
        onHttpResponse?.(200);
        return Promise.resolve({
          ok: true,
          suggestions: [
            {
              category: 'question',
              title: 'Pergunta A',
              body: 'Cartão fictício A.',
              groundedIn: 'inference',
            },
            {
              category: 'question',
              title: 'Pergunta B',
              body: 'Cartão fictício B.',
              groundedIn: 'inference',
            },
          ],
        });
      },
    }));
    const active = parseSessionResult(
      await call(
        policy === 'disabled'
          ? {
              ...withSuggestions,
              options: { ...withSuggestions.options, prepareCopy: true },
            }
          : replayStart,
      ),
    );
    if (!active.ok || !active.copy) throw new Error('Missing active copy');
    emitQuestion();
    await controls.shortcut('help');
    await vi.advanceTimersByTimeAsync(0);
    for (const id of ['suggestion-1', 'suggestion-2'])
      await call({
        version: 15,
        action: 'rate-suggestion',
        id,
        feedback: 'useful',
        comment: 'Voto fictício.',
      });
    await call({
      version: 15,
      action: 'dismiss-suggestion',
      id: 'suggestion-2',
    });
    if (policy === 'revoked')
      await call({ version: 15, action: 'revoke-suggestions' });
    if (policy === 'cleared')
      await call({ version: 15, action: 'clear-suggestion-feedback' });
    if (policy === 'discarded')
      await call({ version: 15, action: 'discard-copy', id: active.copy.id });
    const stopped = await call({ version: 15, action: 'stop' });
    expect(JSON.stringify(stopped)).not.toContain('Entrada efetiva');

    if (policy === 'discarded') {
      expect(archiveSessionCopy).not.toHaveBeenCalled();
      return;
    }
    const replay = archiveSessionCopy.mock.calls[0]?.[1];
    if (policy === 'disabled' || policy === 'revoked') {
      expect(replay).toBeUndefined();
      return;
    }
    expect(replay).toMatchObject({
      attempts: [
        {
          number: 1,
          result: 'success',
          requestBody: body,
          httpStatus: 200,
          model: 'synthetic-model',
          meetingProfile: 'technical-review',
          language: 'pt-BR',
          response: {
            suggestions: [
              { cardId: 'suggestion-1', content: { title: 'Pergunta A' } },
              null,
            ],
          },
        },
      ],
      cards: [{ id: 'suggestion-1', content: { title: 'Pergunta A' } }],
      feedback:
        policy === 'cleared'
          ? []
          : [
              {
                suggestionId: 'suggestion-1',
                value: 'useful',
                comment: 'Voto fictício.',
              },
            ],
    });
    expect(JSON.stringify(replay)).not.toContain('Cartão fictício B.');
  },
);

it.each(['empty', 'network', 'cancelled'] as const)(
  'distinguishes a %s evaluation attempt when stopping',
  async (outcome) => {
    const body = JSON.stringify({ instructions: 'Prompt fictício.' });
    const { call, controls, archiveSessionCopy } = setup('darwin', () => ({
      generate: (request) => {
        request.onDispatch?.(body);
        if (outcome === 'empty')
          return Promise.resolve({ ok: true, suggestions: [] });
        if (outcome === 'network')
          return Promise.resolve({ ok: false, code: 'network' });
        return new Promise((resolve) => {
          request.signal.addEventListener(
            'abort',
            () =>
              resolve({
                ok: false,
                code: 'cancelled',
              }),
            { once: true },
          );
        });
      },
    }));
    await call(replayStart);
    emitQuestion();
    await controls.shortcut('help');
    await vi.advanceTimersByTimeAsync(0);
    await call({ version: 15, action: 'stop' });
    expect(archiveSessionCopy.mock.calls[0]?.[1]).toMatchObject({
      attempts: [
        {
          number: 1,
          result: outcome,
          requestBody: body,
          response:
            outcome === 'empty' ? { suggestions: [], resultUpdates: [] } : null,
        },
      ],
    });
  },
);
function emitQuestion() {
  const start = startMock.mock.calls.at(-1);
  if (!start) throw new Error('Missing synthetic provider');
  start[1]({
    version: 1,
    sessionId: start[0].sessionId,
    source: 'mic',
    locale: 'pt-BR',
    seq: 1,
    timestampMs: 1000,
    type: 'final',
    segmentId: 'synthetic-question',
    startMs: 0,
    endMs: 1000,
    text: 'Qual é o prazo do projeto fictício Aurora?',
  });
}

it('applies a review to the matching session and revision during capture or pause', async () => {
  const generate = vi.fn().mockResolvedValue({
    ok: true,
    suggestions: [],
    resultUpdates: [
      {
        operation: 'upsert',
        key: 'prazo',
        kind: 'question',
        text: 'Qual é o prazo do projeto fictício Aurora?',
        groundedIn: 'meeting',
        evidence: [{ source: 'mic', segmentId: 'synthetic-question' }],
      },
    ],
  });
  const { call } = setup('darwin', () => ({ generate }));
  await call(withSuggestions);
  emitQuestion();
  await vi.advanceTimersByTimeAsync(2_000);
  const published = await read(call);
  if (!published.ok || !published.local || !published.results.items[0])
    throw new Error('Missing synthetic result');
  const review = {
    version: 15,
    action: 'review-result',
    sessionId: published.local.config.sessionId,
    review: {
      key: 'prazo',
      revision: published.results.items[0].revision,
      operation: 'confirm',
    },
  };
  const rejected = { ok: false, code: 'INVALID_REQUEST' };
  expect(await call({ ...review, sessionId: 'older-session' })).toMatchObject(
    rejected,
  );
  expect(await call(review)).toMatchObject({
    ok: true,
    results: { items: [{ key: 'prazo', reviewStatus: 'confirmed' }] },
  });
  await call({ version: 15, action: 'pause' });
  const paused = await read(call);
  if (!paused.ok || !paused.results.items[0])
    throw new Error('Missing paused result');
  const correct = {
    ...review,
    review: {
      ...review.review,
      operation: 'correct',
      text: 'O prazo continua em aberto.',
    },
  };
  expect(await call(correct)).toMatchObject(rejected);
  correct.review.revision = paused.results.items[0].revision;
  expect(await call(correct)).toMatchObject({
    ok: true,
    results: {
      items: [
        { correctedText: correct.review.text, reviewStatus: 'corrected' },
      ],
    },
  });
  expect(generate).toHaveBeenCalledOnce();
  await call({ version: 15, action: 'revoke-suggestions' });
  expect(await call(correct)).toMatchObject(rejected);
  expect(await read(call)).toMatchObject({ results: { items: [] } });
  await call({ version: 15, action: 'stop' });
  await call(demoStart);
  expect(await call(review)).toMatchObject(rejected);
});

it.each(['keep', 'revoke'] as const)(
  'freezes only current reviews when stopping the optional copy after %s',
  async (operation) => {
    const generate = vi.fn<SuggestionProvider['generate']>().mockResolvedValue({
      ok: true,
      suggestions: [],
      resultUpdates: (['decision', 'action', 'question'] as const).map(
        (kind) => ({
          kind,
          operation: 'upsert',
          key: kind,
          text: `Proposta ${kind}.`,
          groundedIn: 'meeting',
          evidence: [{ source: 'mic', segmentId: 'synthetic-question' }],
        }),
      ),
    });
    const { call } = setup('darwin', () => ({ generate }));
    await call({
      ...withSuggestions,
      options: { ...withSuggestions.options, prepareCopy: true },
    });
    emitQuestion();
    await vi.advanceTimersByTimeAsync(2_000);
    const paused = parseSessionResult(
      await call({ version: 15, action: 'pause' }),
    );
    if (!paused.ok || !paused.copy) throw new Error('Missing active copy');
    const id = paused.copy.id;
    for (const review of [
      { key: 'decision', operation: 'confirm' },
      { key: 'action', operation: 'correct', text: 'Correção local.' },
      { key: 'question', operation: 'dismiss' },
    ]) {
      expect(
        await call({
          version: 15,
          action: 'review-result',
          sessionId: id,
          review: { ...review, revision: 1 },
        }),
      ).toMatchObject({ ok: true });
    }
    if (operation === 'revoke')
      await call({ version: 15, action: 'revoke-suggestions' });
    const stopped = parseSessionResult(
      await call({ version: 15, action: 'stop' }),
    );
    if (!stopped.ok || stopped.copy?.phase !== 'review')
      throw new Error('Missing frozen review');
    expect(stopped.results.items).toEqual([]);
    const items = stopped.copy.results.items;
    if (operation === 'revoke') {
      expect(items).toEqual([]);
    } else {
      expect(items).toHaveLength(2);
      expect(items).toContainEqual(
        expect.objectContaining({
          key: 'decision',
          revision: 2,
          reviewStatus: 'confirmed',
        }),
      );
      expect(items).toContainEqual(
        expect.objectContaining({
          key: 'action',
          revision: 2,
          reviewStatus: 'corrected',
          text: 'Proposta action.',
          correctedText: 'Correção local.',
          evidence: [
            expect.objectContaining({
              source: 'mic',
              startMs: 0,
              segmentId: 'synthetic-question',
            }),
          ],
        }),
      );
      const base = saveRequest(id, false, false);
      const save = {
        ...base,
        format: 'json',
        selection: { ...base.selection, actions: true },
      };
      let content: string | undefined;
      saveSessionCopy.mockImplementationOnce((format, getContent) => {
        expect(format).toBe('json');
        content = getContent();
        return Promise.resolve(true);
      });
      expect(await call(save)).toMatchObject({ ok: true });
      expect(content).toContain('Correção local.');
      expect(content).not.toMatch(/Aurora|Proposta decision|Proposta question/);
    }
    expect(generate).toHaveBeenCalledOnce();
  },
);

it('opens only a citation from an active card and rejects arbitrary IDs or URLs', async () => {
  const url = 'https://example.org/evidence';
  const open = vi.fn().mockResolvedValue(undefined);
  const generate = vi.fn().mockResolvedValue({
    ok: true,
    suggestions: [
      {
        category: 'warning',
        title: 'Correção',
        body: 'Afirmação corrigida.',
        groundedIn: 'inference',
        citation: { url, title: 'Fonte', startMs: 0, excerpt: 'Fala' },
      },
    ],
  });
  const { call } = setup('darwin', () => ({ generate }), open);
  expect(
    await call({ version: 15, action: 'open-citation', id: 'suggestion-1' }),
  ).toMatchObject({ ok: false });
  await call(withSuggestions);
  emitQuestion();
  await vi.advanceTimersByTimeAsync(2_000);
  expect(
    await call({
      version: 15,
      action: 'open-citation',
      id: 'suggestion-1',
      url: 'https://evil.example',
    }),
  ).toMatchObject({ ok: false });
  expect(
    await call({ version: 15, action: 'open-citation', id: 'suggestion-2' }),
  ).toMatchObject({ ok: false });
  expect(
    await call({ version: 15, action: 'open-citation', id: 'suggestion-1' }),
  ).toMatchObject({ ok: true });
  expect(open).toHaveBeenCalledExactlyOnceWith(url);
  await call({ version: 15, action: 'revoke-suggestions' });
  expect(
    await call({ version: 15, action: 'open-citation', id: 'suggestion-1' }),
  ).toMatchObject({ ok: false });
  expect(open).toHaveBeenCalledTimes(1);
});

it('connects native events to real Responses serialization with synthetic credentials/transport only', async () => {
  const getApiKey = vi.fn(() => Promise.resolve('synthetic-key'));
  const transport = vi.fn<typeof fetch>().mockResolvedValue(
    new Response(
      JSON.stringify({
        status: 'completed',
        output: [
          {
            type: 'message',
            role: 'assistant',
            status: 'completed',
            content: [
              {
                type: 'output_text',
                text: JSON.stringify({
                  suggestions: [
                    {
                      category: 'question',
                      title: 'Prazo',
                      body: 'Confirme o prazo fictício.',
                      groundedIn: 'inference',
                    },
                  ],
                  resultUpdates: [
                    {
                      operation: 'upsert',
                      key: 'prazo-aurora',
                      kind: 'question',
                      text: 'Qual é o prazo do projeto fictício Aurora?',
                      groundedIn: 'meeting',
                      evidence: [
                        { source: 'mic', segmentId: 'synthetic-question' },
                      ],
                    },
                  ],
                }),
              },
            ],
          },
        ],
      }),
    ),
  );
  const { call } = setup(
    'darwin',
    (authorization, isAuthorized) =>
      new OpenAISuggestionProvider({
        model: authorization.model,
        isAuthorized,
        getApiKey,
        fetch: transport,
      }),
  );
  await call(appleStart);
  emitQuestion();
  await vi.advanceTimersByTimeAsync(1000);
  expect(getApiKey).not.toHaveBeenCalled();
  await call({ version: 15, action: 'stop' });
  await call(withSuggestions);
  emitQuestion();
  await vi.advanceTimersByTimeAsync(2_000);
  expect(transport).toHaveBeenCalledOnce();
  expect(transport.mock.calls[0]?.[0]).toBe(
    'https://api.openai.com/v1/responses',
  );
  const body = transport.mock.calls[0]?.[1]?.body;
  expect(typeof body).toBe('string');
  expect(body).toContain('Qual é o prazo do projeto fictício Aurora?');
  expect(body).not.toMatch(/sessionId|input_audio|input_image/);
  expect(body).toContain('segmentId');
  expect(body).toContain(withSuggestions.options.suggestions.userContext);
  expect(body).toContain('technical-review');
  expect(body).toContain('premissas e trade-offs');
  expect(await read(call)).toMatchObject({
    suggestions: { status: 'exhausted', items: [{ title: 'Prazo' }] },
    results: {
      items: [
        {
          key: 'prazo-aurora',
          kind: 'question',
          text: 'Qual é o prazo do projeto fictício Aurora?',
          evidence: [
            {
              source: 'mic',
              segmentId: 'synthetic-question',
              startMs: 0,
              endMs: 1000,
              text: 'Qual é o prazo do projeto fictício Aurora?',
            },
          ],
        },
      ],
    },
  });
  await vi.advanceTimersByTimeAsync(60000);
  expect(await read(call)).toMatchObject({
    suggestions: {
      status: 'exhausted',
      items: [{ title: 'Prazo', expiresAt: null }],
    },
  });
  await call({
    version: 15,
    action: 'rate-suggestion',
    id: 'suggestion-1',
    feedback: 'useful',
    comment: 'Comentário sintético privado',
  });
  await call({
    version: 15,
    action: 'rate-suggestion',
    id: 'suggestion-1',
    feedback: 'incorrect',
  });
  expect(await read(call)).toMatchObject({
    suggestions: {
      feedback: {
        ratedCards: 1,
        counts: { useful: 0, incorrect: 1 },
        ratings: [
          {
            suggestionId: 'suggestion-1',
            value: 'incorrect',
            comment: 'Comentário sintético privado',
          },
        ],
      },
    },
  });
  await call({ version: 15, action: 'export-suggestion-feedback' });
  expect(exportSuggestionFeedback).toHaveBeenCalledOnce();
  const exported = exportSuggestionFeedback.mock.calls[0]?.[0];
  expect(exported).toMatchObject({
    schema: 'meeting-copilot.suggestion-feedback.v1',
    metrics: { ratedCards: 1, counts: { incorrect: 1 } },
  });
  expect(JSON.stringify(exported)).not.toMatch(
    /suggestion-1|Prazo|Confirme|Aurora|technical-review|synthetic-model|Comentário sintético privado/,
  );
  expect(transport).toHaveBeenCalledOnce();
  expect(JSON.stringify(await read(call))).not.toContain('synthetic-key');
  await call({ version: 15, action: 'revoke-suggestions' });
  expect(await read(call)).toMatchObject({
    session: { phase: 'running', consent: { context: false, capture: true } },
    suggestions: { status: 'disabled', items: [] },
    results: { items: [] },
  });
  expect(stopMock).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(await read(call))).not.toContain(
    withSuggestions.options.suggestions.userContext,
  );
  expect(JSON.stringify(await read(call))).not.toContain('technical-review');
  expect(await read(call)).toMatchObject({
    suggestions: { feedback: { ratedCards: 1 } },
  });
  await call({ version: 15, action: 'clear-suggestion-feedback' });
  expect(await read(call)).toMatchObject({
    suggestions: { feedback: { ratedCards: 0, ratings: [] } },
  });
});

it.each(['pause', 'stop', 'revoke-suggestions', 'reload', 'failure'] as const)(
  'cancels suggestions on %s while a credential mock is pending',
  async (action) => {
    let resolve: (key: string) => void = () => {};
    const getApiKey = vi.fn(
      () =>
        new Promise<string>((done) => {
          resolve = done;
        }),
    );
    const transport = vi.fn<typeof fetch>();
    const { call, window } = setup(
      'darwin',
      (authorization, isAuthorized) =>
        new OpenAISuggestionProvider({
          model: authorization.model,
          isAuthorized,
          getApiKey,
          fetch: transport,
        }),
    );
    await call(withSuggestions);
    emitQuestion();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(getApiKey).toHaveBeenCalledOnce();
    if (action === 'reload')
      window.webContents.on.mock.calls.find(
        ([name]) => name === 'did-start-loading',
      )?.[1]();
    else if (action === 'failure') startMock.mock.calls.at(-1)?.[3]?.();
    else await call({ version: 15, action });
    resolve('synthetic-key');
    await vi.advanceTimersByTimeAsync(0);
    expect(transport).not.toHaveBeenCalled();
    expect(await read(call)).toMatchObject({ suggestions: { items: [] } });
  },
);

it('blocks restart while native cleanup from reload is pending', async () => {
  let finish: () => void = () => {};
  stopMock.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const { call, window } = setup();
  await call(appleStart);
  window.webContents.on.mock.calls.find(
    ([name]) => name === 'did-start-loading',
  )?.[1]();
  expect(await call(appleStart)).toMatchObject({
    ok: false,
    code: 'INVALID_REQUEST',
  });
  expect(startMock).toHaveBeenCalledOnce();
  finish();
  await vi.advanceTimersByTimeAsync(0);
  expect(await call(appleStart)).toMatchObject({ ok: true });
});

it('does not start capture if stop arrives during the mocked OS permission prompt', async () => {
  let finish: (allowed: boolean) => void = () => {};
  requestMicrophoneAccess.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const { call } = setup();
  const starting = call(appleStart);
  await call({ version: 15, action: 'stop' });
  finish(true);
  expect(await starting).toMatchObject({ ok: false });
  expect(createAppleProvider).not.toHaveBeenCalled();
});

it('shutdown waits for late provider creation and its stop before completing', async () => {
  let finishCreation: (value: TranscriptionProvider) => void = () => {};
  let finishStop: () => void = () => {};
  const lateProvider = {
    ...provider,
    stop: vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishStop = resolve;
        }),
    ),
  };
  createAppleProvider.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishCreation = resolve;
      }),
  );
  const { call } = setup();
  const starting = call(appleStart);
  await vi.waitFor(() => expect(createAppleProvider).toHaveBeenCalledOnce());
  let completed = false;
  const shutdown = cleanupSessions().then(() => {
    completed = true;
  });
  await vi.advanceTimersByTimeAsync(0);
  expect(completed).toBe(false);
  finishCreation(lateProvider);
  await vi.advanceTimersByTimeAsync(0);
  expect(lateProvider.stop).toHaveBeenCalledOnce();
  expect(completed).toBe(false);
  finishStop();
  await starting;
  await shutdown;
  expect(completed).toBe(true);
  expect(startMock).not.toHaveBeenCalled();
});

const copyStart = {
  ...appleStart,
  options: { ...appleStart.options, prepareCopy: true as const },
};
const retainedCard = {
  category: 'question',
  title: 'Revisar prazo',
  body: 'Confirme a data com a equipe.',
  groundedIn: 'meeting',
} as const;

function saveRequest(id: string, transcript = true, suggestions = false) {
  return {
    version: appleStart.version,
    action: 'save-copy',
    id,
    format: 'markdown',
    selection: {
      transcript,
      suggestions,
      decisions: false,
      actions: false,
      questions: false,
      risks: false,
      evidence: false,
    },
  };
}

async function prepareReview(call: (request: unknown) => unknown) {
  await call(copyStart);
  emitQuestion();
  const review = parseSessionResult(
    await call({ version: appleStart.version, action: 'stop' }),
  );
  if (!review.ok || review.copy?.phase !== 'review')
    throw new Error('Missing copy review');
  return review.copy.id;
}

it('preserves the review and reports an archive failure without exposing the error', async () => {
  const { call, archiveSessionCopy } = setup();
  archiveSessionCopy.mockRejectedValueOnce(new Error('private path'));
  await prepareReview(call);
  const result = await read(call);
  expect(result).toMatchObject({
    copy: { phase: 'review', archiveStatus: 'failed' },
  });
  expect(JSON.stringify(result)).not.toContain('private path');
  await call({ version: 15, action: 'stop' });
  expect(archiveSessionCopy).toHaveBeenCalledOnce();
});

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (reason: Error) => void = () => {};
  const promise = new Promise<T>((accept, fail) => {
    resolve = accept;
    reject = fail;
  });
  return { promise, resolve, reject };
}

it('collects accepted finals beyond the display and context windows, groups a late echo, and stops before review', async () => {
  const createSuggestions = vi.fn<SuggestionProviderFactory>();
  const { call, controls } = setup('darwin', createSuggestions);
  await call(copyStart);
  const start = startMock.mock.calls.at(-1);
  if (!start) throw new Error('Missing synthetic provider');
  const [config, emit] = start;
  const first: SpeechSegment = {
    version: 1,
    sessionId: config.sessionId,
    locale: config.locale,
    source: 'mic',
    seq: 1,
    timestampMs: 1000,
    startMs: 0,
    endMs: 1000,
    type: 'final',
    segmentId: 'mic-1',
    text: 'A primeira fala do sistema será identificada depois.',
  };
  emit(first);
  for (let seq = 2; seq <= 30; seq++) {
    const startMs = seq * 10_000;
    emit({
      ...first,
      seq,
      startMs,
      endMs: startMs + 1000,
      timestampMs: startMs + 1000,
      segmentId: `mic-${seq}`,
      text: `Trecho de reunião número ${seq}.`,
    });
  }
  emit({ ...first, source: 'system', segmentId: 'late', timestampMs: 302_000 });
  await call({ version: appleStart.version, action: 'pause' });
  emit({
    ...first,
    segmentId: 'paused',
    seq: 31,
    startMs: 303_000,
    endMs: 304_000,
    timestampMs: 304_000,
    text: 'Voz durante a pausa.',
  });
  await call({ version: appleStart.version, action: 'resume' });
  emit({
    ...first,
    segmentId: 'draft',
    seq: 32,
    type: 'partial',
    startMs: 306_000,
    endMs: 307_000,
    timestampMs: 307_000,
    text: 'Hipótese parcial.',
  });
  emit({
    ...first,
    segmentId: 'resumed',
    seq: 33,
    startMs: 306_000,
    endMs: 307_000,
    timestampMs: 307_000,
    text: 'Fala após retomar.',
  });
  const running = await read(call);
  expect(running.ok && running.local?.segments).toHaveLength(12);
  expect(running.ok && running.copy?.phase).toBe('preparing');
  expect(JSON.stringify(running.ok && running.copy)).not.toContain('Trecho');

  const nativeStop = deferred<void>();
  stopMock.mockReturnValueOnce(nativeStop.promise);
  const stopping = controls.shortcut('stop');
  expect(stopMock).toHaveBeenCalledOnce();
  expect(start[2].aborted).toBe(true);
  emit({
    ...first,
    seq: 34,
    segmentId: 'stale',
    text: 'Fala depois de encerrar.',
  });
  const poll = read(call);
  expect(await call(saveRequest(config.sessionId))).toMatchObject({
    ok: false,
  });
  nativeStop.resolve();
  const stopped = await poll;
  expect(stopped.ok && stopped.session.phase).toBe('stopped');
  expect(stopped.ok && stopped.local).toBeNull();
  if (!stopped.ok || stopped.copy?.phase !== 'review')
    throw new Error('Missing review');
  const id = stopped.copy.id;
  await stopping;
  let document: string | undefined;
  saveSessionCopy.mockImplementationOnce((_format, getContent) => {
    document = getContent();
    return Promise.resolve(true);
  });
  expect(await call(saveRequest(id, true, false))).toMatchObject({ ok: true });
  expect(document?.match(/A primeira fala do sistema/g)).toHaveLength(1);
  expect(document).toContain(
    'Áudio do sistema\n    A primeira fala do sistema',
  );
  for (let index = 2; index <= 30; index++)
    expect(document).toContain(`Trecho de reunião número ${index}`);
  expect(document).toContain('Fala após retomar');
  expect(document).not.toMatch(
    /Hipótese parcial|Voz durante a pausa|Fala depois de encerrar/,
  );
  expect(createSuggestions).not.toHaveBeenCalled();
  expect(await read(call)).not.toHaveProperty('copy');
});

it('does not publish a review when native shutdown fails', async () => {
  const { call } = setup();
  const running = parseSessionResult(await call(copyStart));
  if (!running.ok || !running.copy) throw new Error('Missing active copy');
  emitQuestion();
  const nativeStop = deferred<void>();
  stopMock.mockReturnValueOnce(nativeStop.promise);
  const stopping = call({ version: appleStart.version, action: 'stop' });
  const poll = read(call);
  nativeStop.reject(new Error('Native stop failure'));
  expect(await stopping).toMatchObject({
    ok: false,
    code: 'TRANSCRIPTION_START_FAILED',
  });
  expect(await poll).toMatchObject({ ok: true, session: { phase: 'stopped' } });
  expect(await read(call)).not.toHaveProperty('copy');
  expect(await call(saveRequest(running.copy.id))).toMatchObject({ ok: false });
  expect(saveSessionCopy).not.toHaveBeenCalled();
});

it('keeps the confirmed review when an interrupted pause rejects late', async () => {
  const { call } = setup();
  await call(copyStart);
  emitQuestion();
  const nativePause = deferred<void>();
  pauseMock.mockReturnValueOnce(nativePause.promise);
  const pausing = call({ version: appleStart.version, action: 'pause' });
  await call({ version: appleStart.version, action: 'stop' });
  nativePause.reject(new Error('Native pause interrupted by stop'));
  expect(await pausing).toMatchObject({ ok: false });
  const stopped = await read(call);
  if (!stopped.ok || stopped.copy?.phase !== 'review')
    throw new Error('Missing review');
  expect(stopped.copy.transcript[0]?.text).toContain('Aurora');
});

it.each([false, true])(
  'preserves only published and undismissed cards across pause and revocation (clear %s)',
  async (clearCards) => {
    const generate = vi.fn<SuggestionProvider['generate']>().mockResolvedValue({
      ok: true,
      suggestions: [
        retainedCard,
        { ...retainedCard, title: 'Duplicado' },
        { ...retainedCard, title: 'Descartado', body: 'Apague este cartão.' },
      ],
    });
    const { call } = setup('darwin', () => ({ generate }));
    await call({
      ...withSuggestions,
      options: { ...withSuggestions.options, prepareCopy: true },
    });
    emitQuestion();
    await vi.advanceTimersByTimeAsync(2000);
    const running = await read(call);
    if (!running.ok || !running.copy) throw new Error('Missing active copy');
    const discarded = running.suggestions.items.find(
      (card) => card.title === 'Descartado',
    );
    expect(discarded).toBeDefined();
    await call({
      version: appleStart.version,
      action: 'dismiss-suggestion',
      id: discarded?.id,
    });
    await call({ version: appleStart.version, action: 'pause' });
    await call({ version: appleStart.version, action: 'revoke-suggestions' });
    if (clearCards)
      expect(
        await call({
          version: appleStart.version,
          action: 'clear-copy-cards',
          id: running.copy.id,
        }),
      ).toMatchObject({ ok: true });
    await call({ version: appleStart.version, action: 'stop' });
    let document: string | undefined;
    saveSessionCopy.mockImplementationOnce((_format, getContent) => {
      document = getContent();
      return Promise.resolve(true);
    });
    if (clearCards) {
      expect(
        await call(saveRequest(running.copy.id, false, true)),
      ).toMatchObject({ ok: false, code: 'INVALID_REQUEST' });
      expect(saveSessionCopy).not.toHaveBeenCalled();
      expect(
        await call(saveRequest(running.copy.id, true, false)),
      ).toMatchObject({ ok: true });
      expect(document).toContain('Aurora');
    } else {
      expect(
        await call(saveRequest(running.copy.id, false, true)),
      ).toMatchObject({ ok: true });
      expect(document).not.toContain('Aurora');
    }
    expect(document).toBeDefined();
    expect(document?.includes(retainedCard.body)).toBe(!clearCards);
    expect(document).not.toMatch(/Descartado|Apague este cartão|Duplicado/);
    expect(generate).toHaveBeenCalledOnce();
  },
);

it('defaults to no copy and allows discarding a copy in progress without stopping capture', async () => {
  const { call } = setup();
  await call(appleStart);
  emitQuestion();
  expect(
    await call({ version: appleStart.version, action: 'stop' }),
  ).not.toHaveProperty('copy');
  const enabled = parseSessionResult(await call(copyStart));
  if (!enabled.ok || !enabled.copy) throw new Error('Missing active copy');
  const id = enabled.copy.id;
  expect(await call(saveRequest(id))).toMatchObject({
    ok: false,
    code: 'INVALID_REQUEST',
  });
  expect(
    await call({
      version: appleStart.version,
      action: 'discard-copy',
      id: 'unrelated',
    }),
  ).toMatchObject({ ok: false });
  emitQuestion();
  expect(
    await call({ version: appleStart.version, action: 'discard-copy', id }),
  ).toMatchObject({ ok: true, session: { phase: 'running' } });
  expect(
    await call({ version: appleStart.version, action: 'stop' }),
  ).not.toHaveProperty('copy');
  expect(saveSessionCopy).not.toHaveBeenCalled();
});

it('retains the review after cancellation or write failure and clears it only on successful retry', async () => {
  const { call } = setup();
  const id = await prepareReview(call);
  expect(await call(saveRequest('unrelated'))).toMatchObject({
    ok: false,
    code: 'INVALID_REQUEST',
  });
  expect(saveSessionCopy).not.toHaveBeenCalled();
  expect(await call(saveRequest(id))).toMatchObject({
    ok: true,
    copy: { id, phase: 'review' },
  });
  saveSessionCopy.mockRejectedValueOnce(new Error('private filename'));
  expect(await call(saveRequest(id))).toEqual({
    version: appleStart.version,
    ok: false,
    code: 'UNAVAILABLE',
  });
  expect(await read(call)).toMatchObject({ copy: { id, phase: 'review' } });
  saveSessionCopy.mockResolvedValueOnce(true);
  expect(await call(saveRequest(id))).not.toHaveProperty('copy');
  expect(await call(saveRequest(id))).toMatchObject({ ok: false });
  expect(saveSessionCopy).toHaveBeenCalledTimes(3);
});

it.each(['discard', 'reload', 'crash', 'close', 'new session'] as const)(
  'invalidates a delayed save dialog on %s and rejects a concurrent save',
  async (operation) => {
    const { call, window } = setup();
    const id = await prepareReview(call);
    const picker = deferred<boolean>();
    saveSessionCopy.mockReturnValueOnce(picker.promise);
    const saving = call(saveRequest(id));
    expect(await call(saveRequest(id))).toMatchObject({
      ok: false,
      code: 'INVALID_REQUEST',
    });
    expect(saveSessionCopy).toHaveBeenCalledOnce();
    if (operation === 'new session') await call(copyStart);
    else if (operation === 'discard')
      await call({ version: appleStart.version, action: 'discard-copy', id });
    else if (operation === 'close')
      window.once.mock.calls.find(([name]) => name === 'closed')?.[1]();
    else {
      const eventName =
        operation === 'reload' ? 'did-start-loading' : 'render-process-gone';
      window.webContents.on.mock.calls.find(
        ([name]) => name === eventName,
      )?.[1]();
    }
    const getContent = saveSessionCopy.mock.calls[0]?.[1];
    if (!getContent) throw new Error('Missing save dialog');
    expect(getContent()).toBeUndefined();
    picker.resolve(false);
    expect(await saving).toMatchObject({ ok: false });
    const current = await read(call);
    expect(current.ok && current.copy?.id).not.toBe(id);
    if (operation === 'new session')
      expect(current).toMatchObject({ copy: { phase: 'preparing' } });
  },
);
