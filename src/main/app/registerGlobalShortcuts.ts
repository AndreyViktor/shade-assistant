import { app, globalShortcut, ipcMain } from 'electron';
import type { BrowserWindow } from 'electron';
import { join } from 'node:path';
import {
  SHORTCUTS_CHANNEL,
  parseShortcutRequest,
} from '../../contracts/ipc/shortcuts';
import type { ShortcutResult } from '../../contracts/ipc/shortcuts';
import {
  DEFAULT_SHORTCUTS,
  SHORTCUT_ACTIONS,
  migrateLegacyShortcuts,
  parseShortcuts,
} from '../../contracts/shortcuts/configuration';
import type {
  ShortcutAction,
  ShortcutConfiguration,
} from '../../contracts/shortcuts/configuration';
import {
  isMissingFile,
  readBoundedFile,
  writePrivateFile,
} from '../../infrastructure/settings/privateFile';
import { isAuthorizedRenderer } from '../ipc/isAuthorizedRenderer';
import { createGlobalShortcuts } from './globalShortcuts';
import { createNativeCaptureShortcut } from './nativeCaptureShortcut';
import { resolveNativeTranscriberExecutable } from '../../infrastructure/transcription/apple/resolveNativeTranscriberExecutable';

export async function registerGlobalShortcuts(
  window: BrowserWindow,
  rendererUrl: string,
  dispatch: (action: ShortcutAction) => void,
): Promise<void> {
  const path = join(app.getPath('userData'), 'shortcuts.v1.json');
  const operationalActions = SHORTCUT_ACTIONS;
  const native = createNativeCaptureShortcut(() =>
    resolveNativeTranscriberExecutable({
      platform: process.platform,
      isPackaged: app.isPackaged,
      appPath: app.getAppPath(),
      resourcesPath: process.resourcesPath,
    }),
  );
  const registry = createGlobalShortcuts(
    {
      register: (key, callback, action) =>
        action === 'capture'
          ? process.platform === 'darwin'
            ? native.register(key, callback)
            : false
          : globalShortcut.register(key, callback),
      unregister: (key, action) =>
        action === 'capture' ? native.clear() : globalShortcut.unregister(key),
    },
    dispatch,
    operationalActions,
  );
  let current: ShortcutConfiguration = { ...DEFAULT_SHORTCUTS };
  let storageValid = true;
  try {
    const stored = JSON.parse(
      (await readBoundedFile(path, 4096)).toString('utf8'),
    ) as unknown;
    const parsed = parseShortcuts(stored) ?? migrateLegacyShortcuts(stored);
    if (!parsed) throw new Error('INVALID_SHORTCUTS');
    current = parsed;
  } catch (error) {
    if (!isMissingFile(error)) {
      // Invalid storage must not cause unconfirmed shortcuts to be registered.
      storageValid = false;
    }
  }
  if (window.isDestroyed()) return;
  if (storageValid) await registry.apply(current, true);
  if (window.isDestroyed()) {
    await registry.clear();
    return;
  }
  let busy = false;
  let editing = false;
  let closed = false;
  let queue: Promise<void> = Promise.resolve();
  function enqueue<T>(work: () => Promise<T>): Promise<T> {
    const next = queue.then(work);
    queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }
  const allRegistered = () =>
    Object.keys(registry.snapshot()).length === operationalActions.length &&
    native.isActive();
  ipcMain.handle(
    SHORTCUTS_CHANNEL,
    (event, ...args: unknown[]): Promise<ShortcutResult> =>
      enqueue(async () => {
        const fail = (
          code: 'INVALID_REQUEST' | 'FORBIDDEN' | 'UNAVAILABLE' | 'CONFLICT',
        ): ShortcutResult => ({ version: 1, ok: false, code });
        if (closed || !isAuthorizedRenderer(window, rendererUrl, event))
          return fail('FORBIDDEN');
        const request =
          args.length === 1 ? parseShortcutRequest(args[0]) : null;
        if (!request) return fail('INVALID_REQUEST');
        if (request.action === 'editing') {
          if (editing === request.editing)
            return {
              version: 1,
              ok: true,
              shortcuts: current,
              registered: allRegistered(),
            };
          editing = request.editing;
          if (editing) await registry.clear();
          else if (!busy && storageValid) await registry.apply(current, true);
          return {
            version: 1,
            ok: true,
            shortcuts: current,
            registered: allRegistered(),
          };
        }
        if (busy) return fail('UNAVAILABLE');
        if (editing && request.action !== 'read') return fail('UNAVAILABLE');
        busy = true;
        try {
          if (request.action !== 'read') {
            const next =
              request.action === 'restore'
                ? { ...DEFAULT_SHORTCUTS }
                : request.shortcuts;
            if (!(await registry.apply(next))) return fail('CONFLICT');
            try {
              await writePrivateFile(path, JSON.stringify(next));
            } catch {
              if (!window.isDestroyed()) await registry.apply(current);
              return fail('UNAVAILABLE');
            }
            current = next;
            storageValid = true;
          }
          if (!isAuthorizedRenderer(window, rendererUrl, event))
            return fail('FORBIDDEN');
          return {
            version: 1,
            ok: true,
            shortcuts: current,
            registered: allRegistered(),
          };
        } finally {
          busy = false;
          if (editing) await registry.clear();
          else if (!window.isDestroyed() && storageValid && !allRegistered())
            await registry.apply(current, true);
        }
      }),
  );
  window.once('closed', () => {
    closed = true;
    void native.clear();
    void enqueue(() => registry.clear());
    ipcMain.removeHandler(SHORTCUTS_CHANNEL);
  });
}
