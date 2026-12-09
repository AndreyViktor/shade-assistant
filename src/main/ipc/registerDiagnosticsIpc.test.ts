// @vitest-environment node
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron';
import { expect, it, vi } from 'vitest';
import { defaultPreferences } from '../../contracts/settings/preferences';
import type {
  DiagnosticReport,
  DiagnosticResult,
} from '../../contracts/ipc/diagnostics';
import { registerDiagnosticsIpc } from './registerDiagnosticsIpc';
const { handle, removeHandler, showSaveDialog } = vi.hoisted(() => ({
  handle: vi.fn(),
  removeHandler: vi.fn(),
  showSaveDialog: vi.fn(),
}));
vi.mock('electron', () => ({
  ipcMain: { handle, removeHandler },
  dialog: { showSaveDialog },
}));
const report: DiagnosticReport = {
  version: 1,
  versions: { app: '1.0', electron: '45.4.1', os: '25.0' },
  permissions: {
    microphone: 'allowed',
    systemAudio: 'unavailable',
    speechRecognition: 'denied',
    helper: 'allowed',
  },
  preferences: defaultPreferences('darwin'),
  lifecycle: { phase: 'running', mode: 'demo', lastError: null },
  signature: { app: 'valid', helper: 'no-team' },
  fuses: {
    runAsNode: 'enabled',
    nodeOptions: 'enabled',
    inspector: 'enabled',
    asarIntegrity: 'disabled',
    onlyAsar: 'disabled',
  },
};
it('requires authorized preview before explicit export, saves the same data privately and handles cancellation', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'diagnostics-test-'));
  try {
    const frame = { url: 'file:///renderer' };
    const window = {
      isDestroyed: vi.fn(() => false),
      webContents: { mainFrame: frame, on: vi.fn() },
      once: vi.fn(),
    };
    const event = {
      sender: window.webContents,
      senderFrame: frame,
    } as unknown as IpcMainInvokeEvent;
    const collect = vi.fn().mockResolvedValue(report);
    registerDiagnosticsIpc(
      window as unknown as BrowserWindow,
      frame.url,
      collect,
    );
    const handler = handle.mock.calls.at(-1)?.[1] as (
      event: IpcMainInvokeEvent,
      request: unknown,
    ) => Promise<DiagnosticResult>;
    expect(
      await handler(event, { version: 1, action: 'export' }),
    ).toMatchObject({ ok: false, code: 'INVALID_REQUEST' });
    expect(
      await handler(
        {
          ...event,
          senderFrame: { url: frame.url },
        } as unknown as IpcMainInvokeEvent,
        { version: 1, action: 'preview' },
      ),
    ).toMatchObject({ code: 'FORBIDDEN' });
    expect(
      await handler(event, {
        version: 1,
        action: 'preview',
        content: 'private',
      }),
    ).toMatchObject({ code: 'INVALID_REQUEST' });
    expect(await handler(event, { version: 1, action: 'preview' })).toEqual({
      version: 1,
      ok: true,
      action: 'preview',
      report,
    });
    showSaveDialog.mockResolvedValueOnce({ canceled: true });
    expect(
      await handler(event, { version: 1, action: 'export' }),
    ).toMatchObject({ saved: false });
    const path = join(dir, 'report.json');
    showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: path });
    expect(
      await handler(event, { version: 1, action: 'export' }),
    ).toMatchObject({ saved: true });
    expect(await readFile(path, 'utf8')).toBe(
      JSON.stringify(report, null, 2) + '\n',
    );
    if (process.platform !== 'win32')
      expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect(collect).toHaveBeenCalledOnce();
    const onClosed = window.once.mock.calls[0]?.[1] as (() => void) | undefined;
    onClosed?.();
    expect(removeHandler).toHaveBeenCalled();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it('rejects malformed reports and invalidates previews across reloads and crashes', async () => {
  const frame = { url: 'file:///renderer' };
  const listeners = new Map<string, () => void>();
  const window = {
    isDestroyed: () => false,
    webContents: {
      mainFrame: frame,
      on: (name: string, listener: () => void) => listeners.set(name, listener),
    },
    once: vi.fn(),
  };
  const event = {
    sender: window.webContents,
    senderFrame: frame,
  } as unknown as IpcMainInvokeEvent;
  let finish: (value: DiagnosticReport) => void = () => undefined;
  const collect = vi
    .fn()
    .mockResolvedValueOnce({ ...report, transcript: 'private' })
    .mockResolvedValueOnce(report)
    .mockImplementationOnce(
      () =>
        new Promise<DiagnosticReport>((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValueOnce(report);
  registerDiagnosticsIpc(
    window as unknown as BrowserWindow,
    frame.url,
    collect,
  );
  const handler = handle.mock.calls.at(-1)?.[1] as (
    event: IpcMainInvokeEvent,
    request: unknown,
  ) => Promise<DiagnosticResult>;
  const previewRequest = { version: 1, action: 'preview' };
  const exportRequest = { version: 1, action: 'export' };
  expect(await handler(event, previewRequest)).toMatchObject({
    ok: false,
    code: 'UNAVAILABLE',
  });
  expect(await handler(event, exportRequest)).toMatchObject({
    ok: false,
    code: 'INVALID_REQUEST',
  });
  expect(await handler(event, previewRequest)).toMatchObject({ ok: true });
  listeners.get('did-start-loading')?.();
  expect(await handler(event, exportRequest)).toMatchObject({
    ok: false,
    code: 'INVALID_REQUEST',
  });
  const pending = handler(event, previewRequest);
  listeners.get('render-process-gone')?.();
  finish(report);
  expect(await pending).toMatchObject({ ok: false, code: 'FORBIDDEN' });
  expect(await handler(event, exportRequest)).toMatchObject({
    ok: false,
    code: 'INVALID_REQUEST',
  });
  expect(await handler(event, previewRequest)).toMatchObject({ ok: true });
  let finishDialog: (choice: {
    canceled: boolean;
    filePath: string;
  }) => void = () => undefined;
  showSaveDialog.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishDialog = resolve;
      }),
  );
  const saving = handler(event, exportRequest);
  listeners.get('did-start-loading')?.();
  finishDialog({ canceled: false, filePath: '/unused-diagnostic.json' });
  expect(await saving).toMatchObject({ ok: false, code: 'FORBIDDEN' });
});
