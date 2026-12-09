import { trackSessionCleanup } from '../app/sessionCleanup';
import { MeetingSuggestions } from '../../core/meeting/MeetingSuggestions';
import type { SuggestionProviderFactory } from '../../core/meeting/MeetingSuggestions';
import { LocalTranscript } from '../../core/transcription/LocalTranscript';
import { randomUUID } from 'node:crypto';
import { ipcMain, nativeImage } from 'electron';
import {
  VISUAL_CHANNEL,
  VISUAL_INVALIDATED,
  parseVisualRequest,
} from '../../contracts/ipc/visualReview';
import type { VisualResult } from '../../contracts/ipc/visualReview';
import type { SelectableWindow } from '../../infrastructure/windowCapture/selectWindow';
import {
  WindowCaptureError,
  isBoundedPng,
} from '../../infrastructure/windowCapture/captureActiveWindow';
import type { BrowserWindow } from 'electron';
import {
  SESSION_CHANNEL,
  SESSION_IPC_VERSION,
  parseSessionRequest,
} from '../../contracts/ipc/session';
import type { SessionResult } from '../../contracts/ipc/session';
import type { IpcErrorCode } from '../../contracts/ipc/appStatus';
import { DemoPlayback } from '../../infrastructure/transcription/mock/DemoPlayback';
import { AppleNativeTranscriptionError } from '../../infrastructure/transcription/apple/AppleNativeTranscriptionProvider';
import type { TranscriptionProvider } from '../../core/transcription/TranscriptionProvider';
import { MeetingSession } from '../../core/meeting/MeetingSession';
import { VisualCapture } from '../../core/meeting/VisualCapture';
import { SessionCopy } from '../../core/meeting/SessionCopy';
import type { ReplayArchive } from '../../core/meeting/SessionReplay';
import {
  COPY_SECTION_KEYS,
  availableCopySections,
  formatSessionCopy,
  type CopyFormat,
  type SessionCopyReview,
} from '../../contracts/meeting/sessionCopy';
import { isAuthorizedRenderer } from './isAuthorizedRenderer';
import { createSuggestionFeedbackExport } from '../../contracts/meeting/suggestionFeedback';
import type { SuggestionFeedbackExport } from '../../contracts/meeting/suggestionFeedback';

type SessionIpcDependencies = {
  createSuggestionProvider?: SuggestionProviderFactory;
  platform: NodeJS.Platform;
  requestMicrophoneAccess: () => Promise<boolean>;
  createAppleProvider: () => Promise<TranscriptionProvider>;
  exportSuggestionFeedback: (
    feedback: SuggestionFeedbackExport,
  ) => Promise<void>;
  archiveSessionCopy: (
    review: SessionCopyReview,
    replay?: ReplayArchive,
  ) => Promise<void>;
  saveSessionCopy: (
    format: CopyFormat,
    getContent: () => string | undefined,
  ) => Promise<boolean>;
  openCitation?: (url: string) => Promise<void>;
  captureWindow?: (signal: AbortSignal) => Promise<Buffer>;
  listVisualWindows?: (signal: AbortSignal) => Promise<SelectableWindow[]>;
  captureVisualWindow?: (
    target: SelectableWindow,
    signal: AbortSignal,
  ) => Promise<Buffer>;
};

export function registerSessionIpc(
  window: BrowserWindow,
  rendererUrl: string,
  dependencies: SessionIpcDependencies,
): {
  shortcut: (action: 'pause' | 'stop' | 'help') => Promise<void>;
  captureForShortcut: () => Promise<Buffer | undefined>;
  diagnosticLifecycle: () => {
    phase: ReturnType<MeetingSession['snapshot']>['phase'];
    mode: ReturnType<MeetingSession['snapshot']>['mode'];
    lastError: IpcErrorCode | null;
  };
} {
  const session = new MeetingSession();
  const visualCapture = new VisualCapture(
    session,
    dependencies.captureWindow ??
      (() => Promise.reject(new Error('UNAVAILABLE'))),
  );
  const copy = new SessionCopy();
  const suggestions = new MeetingSuggestions(
    session,
    dependencies.createSuggestionProvider ??
      (() => ({
        generate: () => Promise.resolve({ ok: false, code: 'unavailable' }),
      })),
    (id, content, number, index) => copy.addCard(id, content, number, index),
    (attempt, result) => copy.recordAttempt(attempt, result),
  );
  const demo = new DemoPlayback(session);
  const local = new LocalTranscript();
  let activeSessionId: string | undefined;
  let provider: TranscriptionProvider | undefined;
  let startingCapture = false;
  let initializing = false;
  let closing = false;
  let initializationDone = Promise.resolve();
  let finishInitialization = () => {};
  let explicitStop: Promise<void> | undefined;
  let stopping: Promise<void> | undefined;
  let lifecycle = 0;
  let shortcutBusy = false;
  let transitionBusy = false;
  let savingCopy = false;
  let lastError: IpcErrorCode | null = null;
  let visualEpoch = 0;
  let visualPending: AbortController | undefined;
  let visualWindows = new Map<string, SelectableWindow>();
  let visualReviewOpen = false;

  function invalidateVisual(notify = true): void {
    visualEpoch += 1;
    visualPending?.abort();
    visualWindows.clear();
    visualReviewOpen = false;
    if (notify && !window.isDestroyed())
      window.webContents.send(VISUAL_INVALIDATED);
  }

  function visualAllowed(): boolean {
    const current = session.snapshot();
    return (
      !closing &&
      !initializing &&
      !transitionBusy &&
      Boolean(activeSessionId) &&
      current.mode === 'apple-local' &&
      current.phase === 'running'
    );
  }

  const success = (): SessionResult => {
    const currentCopy = copy.snapshot();
    return {
      version: SESSION_IPC_VERSION,
      ok: true,
      session: session.snapshot(),
      demo: demo.snapshot(),
      local: local.snapshot(),
      suggestions: suggestions.snapshot(),
      results: suggestions.resultSnapshot(),
      ...(currentCopy && !stopping && { copy: currentCopy }),
    };
  };
  const failure = (code: IpcErrorCode): SessionResult => {
    lastError = code;
    return { version: SESSION_IPC_VERSION, ok: false, code };
  };

  async function stopProvider(): Promise<void> {
    const active = provider;
    provider = undefined;
    if (!active) return stopping;
    try {
      stopping = active.stop();
      await stopping;
    } catch (error) {
      copy.clear();
      throw error;
    } finally {
      stopping = undefined;
    }
  }

  async function stopSession(reviewCopy = false): Promise<void> {
    invalidateVisual();
    lifecycle += 1;
    activeSessionId = undefined;
    // Freeze the last reviewed revision before clearing live results. Both reads
    // and saves wait for a successful native shutdown before releasing content.
    const preparing = copy.snapshot();
    if (!reviewCopy) copy.clear();
    // Aborting work closes any in-flight replay attempt as cancelled.
    session.stop();
    const replay = reviewCopy
      ? copy.finishReplay(() => suggestions.feedbackRatings())
      : undefined;
    if (reviewCopy && preparing?.phase === 'preparing')
      copy.finish(suggestions.resultSnapshot(), replay?.incomplete);
    suggestions.stop();
    local.clear();
    demo.stop();
    await stopProvider();
    const review = copy.snapshot();
    if (
      reviewCopy &&
      preparing?.phase === 'preparing' &&
      review?.phase === 'review' &&
      review.id === preparing.id
    ) {
      try {
        await dependencies.archiveSessionCopy(review, replay);
        copy.setArchiveStatus(review.id, 'saved');
      } catch {
        copy.setArchiveStatus(review.id, 'failed');
      }
    }
  }

  function receiveNativeEvent(
    event: Parameters<Parameters<TranscriptionProvider['start']>[1]>[0],
  ): void {
    if (event.sessionId !== activeSessionId) return;
    if (!local.receive(event, session.permits('capture'))) return;
    if (event.type === 'final') copy.receive(event);
    suggestions.receive(event);
    const failed =
      event.type === 'error' ||
      (event.type === 'stopped' && event.reason === 'error');
    const snapshot = local.snapshot();
    const ended =
      snapshot &&
      snapshot.channels.length === snapshot.config.sources.length &&
      snapshot.channels.every((channel) => channel.type === 'stopped');
    if (!failed && !ended) return;
    // Preserve the startup failure code returned by provider.start().
    if (startingCapture) return;
    activeSessionId = undefined;
    copy.clear();
    suggestions.stop();
    if (failed) local.fail();
    else local.discardSpeech();
    session.stop();
    demo.stop();
    void stopProvider().catch(() => undefined);
  }

  async function control(
    action: 'pause' | 'resume' | 'stop',
  ): Promise<SessionResult> {
    if (action !== 'stop' && transitionBusy) return failure('INVALID_REQUEST');
    if (action === 'stop') return controlTransition(action);
    transitionBusy = true;
    try {
      return await controlTransition(action);
    } finally {
      transitionBusy = false;
    }
  }

  async function controlTransition(
    action: 'pause' | 'resume' | 'stop',
  ): Promise<SessionResult> {
    const generation = lifecycle;
    if (action === 'pause') {
      const accepted = session.pause();
      if (!accepted) return failure('INVALID_REQUEST');
      invalidateVisual();
      suggestions.pause();
      if (session.snapshot().mode === 'apple-local') {
        try {
          if (!provider) return failure('TRANSCRIPTION_START_FAILED');
          await provider.pause();
        } catch {
          if (generation !== lifecycle) return failure('INVALID_REQUEST');
          await stopSession().catch(() => undefined);
          return failure('TRANSCRIPTION_START_FAILED');
        }
      }
      if (session.snapshot().mode === 'demo') demo.pause();
    }

    if (action === 'resume') {
      if (session.snapshot().phase !== 'paused')
        return failure('INVALID_REQUEST');
      if (session.snapshot().mode === 'apple-local') {
        try {
          if (!provider) return failure('TRANSCRIPTION_START_FAILED');
          await provider.resume();
        } catch {
          if (generation !== lifecycle) return failure('INVALID_REQUEST');
          await stopSession().catch(() => undefined);
          return failure('TRANSCRIPTION_START_FAILED');
        }
      }
      if (generation !== lifecycle) return failure('INVALID_REQUEST');
      const accepted = session.resume();
      if (!accepted) return failure('INVALID_REQUEST');
      suggestions.resume();
      if (session.snapshot().mode === 'demo') demo.resume();
    }

    if (action === 'stop') {
      try {
        explicitStop ??= stopSession(true).finally(() => {
          explicitStop = undefined;
        });
        await explicitStop;
      } catch {
        return failure('TRANSCRIPTION_START_FAILED');
      }
    }

    return success();
  }

  ipcMain.handle(
    VISUAL_CHANNEL,
    async (event, ...args: unknown[]): Promise<VisualResult> => {
      const fail = (
        code:
          | 'INVALID_REQUEST'
          | 'FORBIDDEN'
          | 'UNAVAILABLE'
          | 'CAPTURE_PERMISSION_REQUIRED',
      ): VisualResult => ({ version: 1, ok: false, code });
      if (!isAuthorizedRenderer(window, rendererUrl, event))
        return fail('FORBIDDEN');
      const request = args.length === 1 ? parseVisualRequest(args[0]) : null;
      if (!request) return fail('INVALID_REQUEST');
      if (request.action === 'cancel') {
        invalidateVisual(false);
        return { version: 1, ok: true, kind: 'cancelled' };
      }
      if (!visualAllowed() || visualPending || visualCapture.isPending())
        return fail('INVALID_REQUEST');
      if (request.action === 'list') {
        invalidateVisual(false);
        if (!dependencies.listVisualWindows) return fail('UNAVAILABLE');
      }
      const target =
        request.action === 'capture'
          ? visualWindows.get(request.token)
          : undefined;
      if (
        request.action === 'capture' &&
        (!target || !dependencies.captureVisualWindow)
      )
        return fail('INVALID_REQUEST');
      const generation = visualEpoch;
      const controller = new AbortController();
      visualPending = controller;
      try {
        if (request.action === 'list') {
          const list = dependencies.listVisualWindows;
          if (!list) return fail('UNAVAILABLE');
          const items = await list(controller.signal);
          if (
            controller.signal.aborted ||
            generation !== visualEpoch ||
            !visualAllowed() ||
            !isAuthorizedRenderer(window, rendererUrl, event)
          )
            return fail('INVALID_REQUEST');
          visualReviewOpen = true;
          visualWindows = new Map(items.map((item) => [randomUUID(), item]));
          return {
            version: 1,
            ok: true,
            kind: 'windows',
            windows: [...visualWindows].map(([token, item]) => ({
              token,
              label: item.label,
            })),
          };
        }
        visualWindows.clear();
        const capture = dependencies.captureVisualWindow;
        if (!capture || !target) return fail('INVALID_REQUEST');
        const bytes = await capture(target, controller.signal);
        try {
          if (
            controller.signal.aborted ||
            generation !== visualEpoch ||
            !visualAllowed() ||
            !isAuthorizedRenderer(window, rendererUrl, event)
          )
            return fail('INVALID_REQUEST');
          if (!isBoundedPng(bytes)) return fail('UNAVAILABLE');
          const image = nativeImage.createFromBuffer(bytes);
          const { width, height } = image.getSize();
          if (
            image.isEmpty() ||
            !width ||
            !height ||
            width > 8192 ||
            height > 8192 ||
            width * height > 32_000_000
          )
            return fail('UNAVAILABLE');
          const bitmap = image.toBitmap();
          if (bitmap.length !== width * height * 4) {
            bitmap.fill(0);
            return fail('UNAVAILABLE');
          }
          // Electron returns native BGRA; expose explicit RGBA to the review canvas.
          for (let i = 0; i < bitmap.length; i += 4) {
            const blue = bitmap.readUInt8(i);
            bitmap.writeUInt8(bitmap.readUInt8(i + 2), i);
            bitmap.writeUInt8(blue, i + 2);
          }
          return {
            version: 1,
            ok: true,
            kind: 'image',
            width,
            height,
            pixels: bitmap,
          };
        } finally {
          bytes.fill(0);
        }
      } catch (error) {
        return fail(
          error instanceof WindowCaptureError &&
            error.code === 'permission-required'
            ? 'CAPTURE_PERMISSION_REQUIRED'
            : 'UNAVAILABLE',
        );
      } finally {
        if (visualPending === controller) visualPending = undefined;
      }
    },
  );

  ipcMain.handle(
    SESSION_CHANNEL,
    async (event, ...args: unknown[]): Promise<SessionResult> => {
      if (!isAuthorizedRenderer(window, rendererUrl, event))
        return failure('FORBIDDEN');
      const request = args.length === 1 ? parseSessionRequest(args[0]) : null;
      if (!request) return failure('INVALID_REQUEST');

      // A poll triggered by a global stop shortcut must see the confirmed review.
      if (request.action === 'read' && explicitStop && copy.snapshot()) {
        await explicitStop.catch(() => undefined);
      }

      if (request.action === 'start') {
        if (
          closing ||
          initializing ||
          explicitStop ||
          stopping ||
          session.snapshot().phase === 'running' ||
          session.snapshot().phase === 'paused'
        )
          return failure('INVALID_REQUEST');
        initializing = true;
        initializationDone = new Promise((resolve) => {
          finishInitialization = resolve;
        });
        const generation = ++lifecycle;
        try {
          const options = request.options;
          if (options.mode === 'openai-stt')
            return failure('REMOTE_STT_DEFERRED');
          if (options.mode === 'apple-local') {
            if (!options.consent.capture)
              return failure('CAPTURE_CONSENT_REQUIRED');
            if (options.consent.remoteAudio) return failure('INVALID_REQUEST');
            if (dependencies.platform !== 'darwin')
              return failure('TRANSCRIPTION_UNAVAILABLE');
            if (options.sources.includes('mic')) {
              try {
                if (!(await dependencies.requestMicrophoneAccess()))
                  return failure('CAPTURE_PERMISSION_REQUIRED');
              } catch {
                return failure('CAPTURE_PERMISSION_REQUIRED');
              }
              if (!isAuthorizedRenderer(window, rendererUrl, event))
                return failure('FORBIDDEN');
            }
          }
          if (generation !== lifecycle)
            return failure('TRANSCRIPTION_START_FAILED');
          if (!session.start(options)) return failure('INVALID_REQUEST');
          copy.clear();
          suggestions.clearFeedback();
          local.clear();
          activeSessionId = undefined;

          if (options.mode === 'demo') {
            demo.start();
            return success();
          }

          try {
            const created = await dependencies.createAppleProvider();
            if (generation !== lifecycle) {
              await created.stop().catch(() => undefined);
              return failure('TRANSCRIPTION_START_FAILED');
            }
            provider = created;
          } catch {
            if (generation === lifecycle) session.stop();
            return failure('TRANSCRIPTION_UNAVAILABLE');
          }
          if (!isAuthorizedRenderer(window, rendererUrl, event)) {
            await stopSession().catch(() => undefined);
            return failure('FORBIDDEN');
          }

          const config = {
            sessionId: randomUUID().replaceAll('-', ''),
            sources: options.sources,
            locale: options.locale,
          };
          activeSessionId = config.sessionId;
          if (options.prepareCopy)
            copy.start(config.sessionId, options.prepareReplay);
          local.start(config);
          suggestions.start(config, options.suggestions);
          startingCapture = true;
          try {
            await session.run(
              'capture',
              (signal) =>
                provider?.start(config, receiveNativeEvent, signal, () => {
                  if (activeSessionId !== config.sessionId) return;
                  activeSessionId = undefined;
                  copy.clear();
                  suggestions.stop();
                  local.fail();
                  session.stop();
                  void stopProvider().catch(() => undefined);
                }) ??
                Promise.reject(new AppleNativeTranscriptionError('aborted')),
            );
            if (
              generation !== lifecycle ||
              session.snapshot().phase !== 'running'
            )
              return failure('TRANSCRIPTION_START_FAILED');
            if (!isAuthorizedRenderer(window, rendererUrl, event)) {
              await stopSession().catch(() => undefined);
              return failure('FORBIDDEN');
            }
            return success();
          } catch (error) {
            if (generation !== lifecycle)
              return failure('TRANSCRIPTION_START_FAILED');
            activeSessionId = undefined;
            copy.clear();
            local.clear();
            suggestions.stop();
            session.stop();
            demo.stop();
            await stopProvider().catch(() => undefined);
            return failure(mapTranscriptionFailure(error));
          } finally {
            if (generation === lifecycle) startingCapture = false;
          }
        } finally {
          initializing = false;
          finishInitialization();
        }
      }

      if (
        request.action === 'pause' ||
        request.action === 'resume' ||
        request.action === 'stop'
      ) {
        const result = await control(request.action);
        if (!result.ok) return result;
      }
      if (request.action === 'revoke-suggestions') {
        copy.revokeReplay();
        session.revokeContext();
        suggestions.stop();
      }
      if (request.action === 'dismiss-suggestion') {
        if (session.snapshot().mode === 'demo') demo.dismiss(request.id);
        else {
          suggestions.dismiss(request.id);
          copy.dismiss(request.id);
        }
      }
      if (
        request.action === 'discard-copy' ||
        request.action === 'clear-copy-cards'
      ) {
        const current = copy.snapshot();
        if (!current || current.id !== request.id)
          return failure('INVALID_REQUEST');
        if (request.action === 'discard-copy') copy.clear();
        else if (current.phase === 'preparing' && !stopping) copy.clearCards();
        else return failure('INVALID_REQUEST');
      }
      if (request.action === 'save-copy') {
        const current = copy.snapshot();
        if (
          current?.phase !== 'review' ||
          current.id !== request.id ||
          explicitStop ||
          stopping ||
          savingCopy
        )
          return failure('INVALID_REQUEST');
        const available = availableCopySections(current);
        if (
          COPY_SECTION_KEYS.some(
            (key) => request.selection[key] && !available[key],
          )
        )
          return failure('INVALID_REQUEST');
        savingCopy = true;
        try {
          const saved = await dependencies.saveSessionCopy(
            request.format,
            () => {
              if (!isAuthorizedRenderer(window, rendererUrl, event))
                return undefined;
              const review = copy.snapshot();
              if (review?.phase !== 'review' || review.id !== request.id)
                return undefined;
              return formatSessionCopy(
                review,
                request.selection,
                request.format,
              );
            },
          );
          if (copy.snapshot()?.id !== request.id)
            return failure('INVALID_REQUEST');
          if (saved) copy.clear();
        } catch {
          return failure('UNAVAILABLE');
        } finally {
          savingCopy = false;
        }
      }
      if (request.action === 'open-citation') {
        const url = suggestions.citationUrl(request.id);
        if (!url || !dependencies.openCitation)
          return failure('INVALID_REQUEST');
        try {
          await dependencies.openCitation(url);
        } catch {
          return failure('UNAVAILABLE');
        }
      }
      if (request.action === 'rate-suggestion') {
        if (session.snapshot().mode !== 'demo')
          suggestions.rate(request.id, request.feedback, request.comment);
      }
      if (request.action === 'review-result') {
        const current = session.snapshot();
        if (
          current.mode !== 'apple-local' ||
          (current.phase !== 'running' && current.phase !== 'paused') ||
          !current.consent.context ||
          activeSessionId !== request.sessionId ||
          !suggestions.reviewResult(request.review)
        )
          return failure('INVALID_REQUEST');
      }
      if (request.action === 'clear-suggestion-feedback')
        suggestions.clearFeedback();
      if (request.action === 'revoke-visual-shortcut') {
        session.revokeVisualShortcut();
        visualCapture.cancel();
        invalidateVisual();
      }
      if (request.action === 'export-suggestion-feedback') {
        try {
          await dependencies.exportSuggestionFeedback(
            createSuggestionFeedbackExport(suggestions.snapshot().feedback),
          );
        } catch {
          return failure('UNAVAILABLE');
        }
      }

      if (!isAuthorizedRenderer(window, rendererUrl, event))
        return failure('FORBIDDEN');
      return success();
    },
  );

  const cleanup = async () => {
    closing = true;
    try {
      await stopSession();
    } finally {
      await initializationDone;
    }
  };
  const untrack = trackSessionCleanup(cleanup);

  // Reload/crash/close must not leave authorized capture behind.
  window.webContents.on('did-start-loading', () => {
    if (initializing || session.snapshot().phase !== 'idle')
      void stopSession().catch(() => undefined);
  });
  window.webContents.on('render-process-gone', () => {
    void stopSession().catch(() => undefined);
  });
  window.once('closed', () => {
    void cleanup()
      .catch(() => undefined)
      .finally(untrack);
    ipcMain.removeHandler(SESSION_CHANNEL);
    ipcMain.removeHandler(VISUAL_CHANNEL);
  });
  return {
    captureForShortcut: () =>
      closing ||
      initializing ||
      transitionBusy ||
      !activeSessionId ||
      visualPending ||
      visualReviewOpen
        ? Promise.resolve(undefined)
        : visualCapture.captureForShortcut(),
    diagnosticLifecycle() {
      const { phase, mode } = session.snapshot();
      return { phase, mode, lastError };
    },
    async shortcut(action) {
      if (closing || (initializing && action !== 'stop')) return;
      if (action === 'help') {
        suggestions.requestManual();
        return;
      }
      if (shortcutBusy && action !== 'stop') return;
      const phase = session.snapshot().phase;
      if (action === 'pause' && phase !== 'running' && phase !== 'paused')
        return;
      if (
        action === 'stop' &&
        phase !== 'running' &&
        phase !== 'paused' &&
        !initializing
      )
        return;
      shortcutBusy = true;
      try {
        await control(
          action === 'pause' && phase === 'paused' ? 'resume' : action,
        );
      } finally {
        shortcutBusy = false;
      }
    },
  };
}

function mapTranscriptionFailure(error: unknown): IpcErrorCode {
  if (!(error instanceof AppleNativeTranscriptionError))
    return 'TRANSCRIPTION_START_FAILED';
  switch (error.code) {
    case 'permission-denied':
      return 'CAPTURE_PERMISSION_REQUIRED';
    case 'assets-unavailable':
      return 'TRANSCRIPTION_ASSETS_UNAVAILABLE';
    case 'unsupported-locale':
      return 'TRANSCRIPTION_LOCALE_UNSUPPORTED';
    case 'unavailable':
    case 'helper-unavailable':
      return 'TRANSCRIPTION_UNAVAILABLE';
    default:
      return 'TRANSCRIPTION_START_FAILED';
  }
}
