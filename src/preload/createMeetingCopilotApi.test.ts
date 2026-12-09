import { emptyDemo } from '../contracts/meeting/demo';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  APP_STATUS,
  APP_STATUS_CHANNEL,
  ipcFailure,
} from '../contracts/ipc/appStatus';
import { createMeetingCopilotApi } from './createMeetingCopilotApi';
import { emptySuggestionFeedback } from '../contracts/meeting/suggestionFeedback';
import { DIAGNOSTICS_CHANNEL } from '../contracts/ipc/diagnostics';

afterEach(() => vi.useRealTimers());

it('restricts diagnostics actions and redacts invalid responses and transport errors', async () => {
  const invoke = vi
    .fn()
    .mockResolvedValueOnce({
      version: 1,
      ok: true,
      action: 'export',
      saved: true,
      secret: 'private',
    })
    .mockRejectedValueOnce(new Error('private'));
  const api = createMeetingCopilotApi(invoke);
  expect(await Reflect.apply(api.diagnostics, api, ['other'])).toMatchObject({
    code: 'INVALID_REQUEST',
  });
  expect(invoke).not.toHaveBeenCalled();
  expect(await api.diagnostics('export')).toMatchObject({
    code: 'INVALID_RESPONSE',
  });
  expect(invoke).toHaveBeenCalledWith(DIAGNOSTICS_CHANNEL, {
    version: 1,
    action: 'export',
  });
  expect(await api.diagnostics('preview')).toMatchObject({
    code: 'UNAVAILABLE',
  });
});

describe('limited preload API', () => {
  const success = { version: 1, ok: true, status: APP_STATUS };

  it('exposes only a frozen method and invokes only the fixed channel', async () => {
    const invoke = vi.fn().mockResolvedValue(success);
    const api = createMeetingCopilotApi(invoke);
    expect(Object.keys(api)).toEqual([
      'onVisualInvalidated',
      'visualReview',
      'diagnostics',
      'setShortcutEditing',
      'shortcuts',
      'session',
      'getStatus',
      'getSettings',
      'savePreferences',
      'importSecret',
      'removeSecret',
      'getReadiness',
      'openPermissionSettings',
    ]);
    expect(Object.isFrozen(api)).toBe(true);
    expect(await api.getStatus()).toEqual(success);
    expect(invoke).toHaveBeenCalledExactlyOnceWith(APP_STATUS_CHANNEL, {
      version: 1,
    });
  });

  it('rejects runtime arguments without sending them to main', async () => {
    const invoke = vi.fn();
    const api = createMeetingCopilotApi(invoke);
    expect(
      await Reflect.apply(api.getStatus, api, ['arbitrary:channel']),
    ).toEqual(ipcFailure('INVALID_REQUEST'));
    expect(invoke).not.toHaveBeenCalled();
  });

  it('redacts rejected transport errors and validates responses', async () => {
    const invoke = vi
      .fn()
      .mockRejectedValueOnce(new Error('fake-secret /private/path'))
      .mockResolvedValueOnce({ ...success, secret: 'fake-secret' });
    const api = createMeetingCopilotApi(invoke);
    expect(await api.getStatus()).toEqual(ipcFailure('UNAVAILABLE'));
    expect(await api.getStatus()).toEqual(ipcFailure('INVALID_RESPONSE'));
  });

  it('times out a stalled request and ignores its late failure', async () => {
    vi.useFakeTimers();
    let rejectLate: (reason: Error) => void = () => {
      throw new Error('not started');
    };
    const api = createMeetingCopilotApi(
      () =>
        new Promise((_resolve, reject) => {
          rejectLate = reject;
        }),
    );
    const result = api.getStatus();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await result).toEqual(ipcFailure('TIMEOUT'));
    rejectLate(new Error('late private failure'));
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('supports independent concurrent read-only requests and clears timers', async () => {
    vi.useFakeTimers();
    const api = createMeetingCopilotApi(() => Promise.resolve(success));
    expect(await Promise.all([api.getStatus(), api.getStatus()])).toEqual([
      success,
      success,
    ]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('readiness preload boundary', () => {
  const readiness = {
    owner: {
      capture: 'MeetingCopilotTranscriber' as const,
      host: 'Meeting Copilot' as const,
    },
    microphone: { state: 'not-requested' as const, detail: 'exact' as const },
    systemAudio: {
      state: 'denied' as const,
      detail: 'screen-preflight-ambiguous' as const,
    },
    speechRecognition: { state: 'allowed' as const, detail: 'exact' as const },
    helper: { state: 'allowed' as const, detail: 'exact' as const },
    helperIdentity: {
      process: 'MeetingCopilotTranscriber' as const,
      bundleIdentifier: 'local.meetingcopilot.transcriber',
      signingIdentifier: 'local.meetingcopilot.transcriber',
      signature: 'no-team' as const,
    },
  };

  it('uses only closed read and settings actions', async () => {
    const invoke = vi
      .fn()
      .mockResolvedValueOnce({
        version: 1,
        ok: true,
        action: 'check',
        readiness,
      })
      .mockResolvedValueOnce({
        version: 1,
        ok: true,
        action: 'open-settings',
        target: 'microphone',
      });
    const api = createMeetingCopilotApi(invoke);
    expect(await api.getReadiness()).toMatchObject({
      ok: true,
      readiness: { microphone: { state: 'not-requested' } },
    });
    expect(await api.openPermissionSettings('microphone')).toMatchObject({
      ok: true,
      target: 'microphone',
    });
    expect(invoke.mock.calls).toEqual([
      ['meeting-copilot:readiness', { version: 1, action: 'check' }],
      [
        'meeting-copilot:readiness',
        { version: 1, action: 'open-settings', target: 'microphone' },
      ],
    ]);
  });

  it('blocks arbitrary targets, extra args and malformed responses', async () => {
    const invoke = vi.fn().mockResolvedValue({
      version: 1,
      ok: true,
      action: 'check',
      readiness: { ...readiness, privatePath: '/private/helper' },
    });
    const api = createMeetingCopilotApi(invoke);
    expect(
      await Reflect.apply(api.openPermissionSettings, null, ['arbitrary']),
    ).toMatchObject({ ok: false, code: 'INVALID_REQUEST' });
    expect(
      await Reflect.apply(api.getReadiness, null, ['extra']),
    ).toMatchObject({ ok: false, code: 'INVALID_REQUEST' });
    expect(invoke).not.toHaveBeenCalled();
    expect(await api.getReadiness()).toMatchObject({
      ok: false,
      code: 'INVALID_RESPONSE',
    });
  });
});

describe('settings preload boundary', () => {
  const preferences = {
    version: 5 as const,
    audioSource: 'both' as const,
    suggestionProvider: 'openai' as const,
    suggestionModel: 'gpt-5.4-mini' as const,
    mode: 'demo' as const,
    sttProvider: 'apple-local' as const,
    language: 'pt-BR' as const,
  };
  const success = {
    version: 1,
    ok: true,
    settings: { preferences, credential: 'missing' },
  };
  it('uses fixed settings actions and validates replies', async () => {
    const invoke = vi.fn().mockResolvedValue(success);
    const api = createMeetingCopilotApi(invoke);
    expect(await api.getSettings()).toEqual(success);
    expect(await api.savePreferences(preferences)).toEqual(success);
    expect(await api.importSecret()).toEqual(success);
    expect(await api.removeSecret()).toEqual(success);
    expect(invoke.mock.calls).toEqual([
      ['meeting-copilot:settings', { version: 1, action: 'read' }],
      ['meeting-copilot:settings', { version: 1, action: 'save', preferences }],
      ['meeting-copilot:settings', { version: 1, action: 'import-secret' }],
      ['meeting-copilot:settings', { version: 1, action: 'remove-secret' }],
    ]);
    const legacy = {
      version: 1,
      mode: 'demo',
      sttProvider: 'apple-local',
      language: 'pt-BR',
    };
    invoke.mockResolvedValue({
      ...success,
      settings: { ...success.settings, preferences: legacy },
    });
    expect(await api.getSettings()).toEqual(ipcFailure('INVALID_RESPONSE'));
    expect(await Reflect.apply(api.savePreferences, null, [legacy])).toEqual(
      ipcFailure('INVALID_REQUEST'),
    );
    const legacyV2 = {
      ...legacy,
      version: 2,
      suggestionProvider: 'openai',
      suggestionModel: 'gpt-5.4',
    };
    invoke.mockResolvedValue({
      ...success,
      settings: { ...success.settings, preferences: legacyV2 },
    });
    expect(await api.getSettings()).toEqual(ipcFailure('INVALID_RESPONSE'));
    expect(await Reflect.apply(api.savePreferences, null, [legacyV2])).toEqual(
      ipcFailure('INVALID_REQUEST'),
    );
    invoke.mockResolvedValue({ ...success, secret: 'synthetic' });
    expect(await api.getSettings()).toEqual(ipcFailure('INVALID_RESPONSE'));
  });
  it('blocks paths, secret values, extra args and invalid preferences before IPC', async () => {
    const invoke = vi.fn();
    const api = createMeetingCopilotApi(invoke);
    for (const method of [
      api.getSettings,
      api.importSecret,
      api.removeSecret,
    ]) {
      expect(await Reflect.apply(method, null, ['/private/key'])).toEqual(
        ipcFailure('INVALID_REQUEST'),
      );
    }
    expect(
      await Reflect.apply(api.savePreferences, null, [
        { ...preferences, key: 'synthetic' },
      ]),
    ).toEqual(ipcFailure('INVALID_REQUEST'));
    expect(
      await Reflect.apply(api.savePreferences, null, [preferences, 'extra']),
    ).toEqual(ipcFailure('INVALID_REQUEST'));
    expect(invoke).not.toHaveBeenCalled();
  });
  it('redacts errors and times out stalled settings reads', async () => {
    const invoke = vi.fn().mockRejectedValueOnce(new Error('synthetic-secret'));
    const api = createMeetingCopilotApi(invoke);
    expect(await api.getSettings()).toEqual(ipcFailure('UNAVAILABLE'));
    vi.useFakeTimers();
    invoke.mockReturnValue(new Promise(() => {}));
    const result = api.getSettings();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await result).toEqual(ipcFailure('TIMEOUT'));
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('session preload boundary', () => {
  it('uses only the fixed channel, validates requests and redacts replies', async () => {
    const reply = {
      version: 15,
      ok: true,
      demo: emptyDemo(),
      local: null,
      suggestions: {
        items: [],
        remainingRequests: 0,
        status: 'disabled',
        diagnostics: null,
        feedback: emptySuggestionFeedback(),
      },
      results: { items: [] },
      session: {
        phase: 'idle',
        mode: 'demo',
        consent: { capture: false, context: false, remoteAudio: false },
      },
    };
    const invoke = vi.fn().mockResolvedValue(reply);
    const api = createMeetingCopilotApi(invoke);
    expect(await api.session({ version: 15, action: 'read' })).toEqual(reply);
    expect(invoke).toHaveBeenCalledExactlyOnceWith('meeting-copilot:session', {
      version: 15,
      action: 'read',
    });
    invoke.mockClear();
    for (const args of [
      [],
      [{ version: 7, action: 'read' }],
      [{ version: 15, action: 'send' }],
      [{ version: 15, action: 'stop' }, 'extra'],
    ])
      expect(await Reflect.apply(api.session, null, args)).toEqual({
        ...ipcFailure('INVALID_REQUEST'),
        version: 15,
      });
    expect(invoke).not.toHaveBeenCalled();
    invoke.mockResolvedValue({ ...reply, secret: 'synthetic' });
    expect(await api.session({ version: 15, action: 'read' })).toEqual({
      ...ipcFailure('INVALID_RESPONSE'),
      version: 15,
    });
    invoke.mockRejectedValue(new Error('private'));
    expect(await api.session({ version: 15, action: 'stop' })).toEqual({
      ...ipcFailure('UNAVAILABLE'),
      version: 15,
    });
  });
  it('times out session commands with an explicit unconfirmed result', async () => {
    vi.useFakeTimers();
    const api = createMeetingCopilotApi(() => new Promise(() => {}));
    const result = api.session({ version: 15, action: 'stop' });
    await vi.advanceTimersByTimeAsync(15000);
    expect(await result).toEqual({ ...ipcFailure('TIMEOUT'), version: 15 });
    expect(vi.getTimerCount()).toBe(0);
  });
  it('forwards a review without allowing the renderer to replace its evidence', async () => {
    const invoke = vi
      .fn()
      .mockResolvedValue({ version: 15, ok: false, code: 'INVALID_REQUEST' });
    const api = createMeetingCopilotApi(invoke);
    const request = {
      version: 15,
      action: 'review-result',
      sessionId: 'live-session',
      review: {
        key: 'risco',
        revision: 1,
        operation: 'correct',
        text: 'Solicitar confirmação.',
      },
    } as const;
    await api.session(request);
    expect(invoke).toHaveBeenCalledExactlyOnceWith(
      'meeting-copilot:session',
      request,
    );
    const invalid = {
      ...request,
      review: { ...request.review, evidence: [] },
    };
    expect(await api.session(invalid as never)).toEqual({
      version: 15,
      ok: false,
      code: 'INVALID_REQUEST',
    });
    expect(invoke).toHaveBeenCalledTimes(1);
  });
  it('lets the main process choose the destination and produce the file', async () => {
    const invoke = vi
      .fn()
      .mockResolvedValue({ version: 15, ok: false, code: 'UNAVAILABLE' });
    const api = createMeetingCopilotApi(invoke);
    const save = {
      version: 15,
      action: 'save-copy',
      id: 'copy-id',
      format: 'json',
      selection: {
        transcript: false,
        suggestions: false,
        decisions: true,
        actions: false,
        questions: false,
        risks: false,
        evidence: true,
      },
    } as const;
    await api.session(save);
    expect(invoke).toHaveBeenCalledExactlyOnceWith(
      'meeting-copilot:session',
      save,
    );
    invoke.mockClear();
    for (const added of [
      { markdown: 'untrusted' },
      { filePath: '/private/example.md' },
    ]) {
      expect(await api.session({ ...save, ...added })).toEqual({
        version: 15,
        ok: false,
        code: 'INVALID_REQUEST',
      });
    }
    expect(invoke).not.toHaveBeenCalled();
  });
});

it('restricts visual requests and validates preview dimensions and byte length', async () => {
  const invoke = vi.fn().mockResolvedValue({
    version: 1,
    ok: true,
    kind: 'image',
    width: 2,
    height: 2,
    pixels: new Uint8Array(3),
  });
  const api = createMeetingCopilotApi(invoke);
  expect(
    await api.visualReview({ version: 1, action: 'capture', token: 'invalid' }),
  ).toMatchObject({ ok: false, code: 'INVALID_REQUEST' });
  expect(invoke).not.toHaveBeenCalled();
  expect(await api.visualReview({ version: 1, action: 'list' })).toMatchObject({
    ok: false,
    code: 'UNAVAILABLE',
  });
  expect(invoke).toHaveBeenCalledWith('meeting-copilot:visual-review', {
    version: 1,
    action: 'list',
  });
});
