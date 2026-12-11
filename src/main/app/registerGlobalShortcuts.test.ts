// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { DEFAULT_SHORTCUTS } from '../../contracts/shortcuts/configuration';
import { registerGlobalShortcuts } from './registerGlobalShortcuts';

const mocks = vi.hoisted(() => ({
  directory: '',
  handle: vi.fn(),
  removeHandler: vi.fn(),
  register: vi.fn(),
  unregister: vi.fn(),
  nativeRegister: vi.fn(),
  nativeClear: vi.fn(),
  nativeActive: vi.fn(),
}));
vi.mock('electron', () => ({
  app: { getPath: () => mocks.directory },
  globalShortcut: { register: mocks.register, unregister: mocks.unregister },
  ipcMain: { handle: mocks.handle, removeHandler: mocks.removeHandler },
}));
vi.mock('./nativeCaptureShortcut', () => ({
  createNativeCaptureShortcut: () => ({
    register: mocks.nativeRegister,
    clear: mocks.nativeClear,
    isActive: mocks.nativeActive,
  }),
}));
let directory = '';
const platformDescriptor = Object.getOwnPropertyDescriptor(process, 'platform');
if (!platformDescriptor) throw new Error('Missing process platform');

beforeEach(() => {
  // These fixtures inject the Apple native shortcut registry.
  Object.defineProperty(process, 'platform', {
    ...platformDescriptor,
    value: 'darwin',
  });
});
afterEach(async () => {
  Object.defineProperty(process, 'platform', platformDescriptor);
  await rm(directory, { recursive: true, force: true });
  vi.clearAllMocks();
});
it('loads a valid legacy file without changing the four saved choices', async () => {
  directory = await mkdtemp(join(tmpdir(), 't028-'));
  mocks.directory = directory;
  const legacy = {
    window: DEFAULT_SHORTCUTS.window,
    pause: DEFAULT_SHORTCUTS.pause,
    stop: DEFAULT_SHORTCUTS.stop,
    help: DEFAULT_SHORTCUTS.capture,
  };
  await writeFile(join(directory, 'shortcuts.v1.json'), JSON.stringify(legacy));
  mocks.register.mockReturnValue(true);
  mocks.nativeRegister.mockResolvedValue(true);
  mocks.nativeActive.mockReturnValue(true);
  const frame = { url: 'file:///test' };
  const contents = { mainFrame: frame };
  const window = {
    isDestroyed: () => false,
    webContents: contents,
    once: vi.fn(),
  } as unknown as BrowserWindow;
  await registerGlobalShortcuts(window, frame.url, vi.fn());
  const handler = mocks.handle.mock.calls[0]?.[1] as (
    event: unknown,
    request: unknown,
  ) => Promise<unknown>;
  const result = await handler(
    { sender: contents, senderFrame: frame },
    { version: 1, action: 'read' },
  );
  expect(result).toMatchObject({
    ok: true,
    registered: true,
    shortcuts: { ...legacy, capture: 'CommandOrControl+Alt+Shift+F1' },
  });
  expect(
    JSON.parse(await readFile(join(directory, 'shortcuts.v1.json'), 'utf8')),
  ).toEqual(legacy);
});
it('persists confirmed changes, reloads them on restart and releases registrations on close', async () => {
  directory = await mkdtemp(join(tmpdir(), 't068-'));
  mocks.directory = directory;
  mocks.nativeRegister.mockResolvedValue(true);
  mocks.nativeActive.mockReturnValue(true);
  const keys = new Set<string>();
  mocks.register.mockImplementation((key: string) => {
    if (keys.has(key)) return false;
    keys.add(key);
    return true;
  });
  mocks.unregister.mockImplementation((key: string) => keys.delete(key));
  const frame = { url: 'file:///test' };
  const close = vi.fn();
  const contents = { mainFrame: frame };
  const window = {
    isDestroyed: () => false,
    webContents: contents,
    once: close,
  } as unknown as BrowserWindow;
  await registerGlobalShortcuts(window, frame.url, vi.fn());
  const handler = mocks.handle.mock.calls[0]?.[1] as (
    event: unknown,
    request: unknown,
  ) => Promise<unknown>;
  const event = { sender: contents, senderFrame: frame };
  expect(
    await handler(
      { sender: {}, senderFrame: frame },
      { version: 1, action: 'read' },
    ),
  ).toMatchObject({ ok: false, code: 'FORBIDDEN' });
  expect(
    await handler(event, { version: 1, action: 'editing', editing: 'yes' }),
  ).toMatchObject({ ok: false, code: 'INVALID_REQUEST' });
  expect(
    await handler(event, { version: 1, action: 'editing', editing: true }),
  ).toMatchObject({ ok: true, registered: false });
  expect(keys.size).toBe(0);
  expect(
    await handler(event, { version: 1, action: 'editing', editing: false }),
  ).toMatchObject({ ok: true, registered: true });
  expect(keys.size).toBe(4);
  expect(keys.has(DEFAULT_SHORTCUTS.capture)).toBe(false);
  const next = { ...DEFAULT_SHORTCUTS, help: 'CommandOrControl+Alt+Shift+F7' };
  expect(
    await handler(event, { version: 1, action: 'save', shortcuts: next }),
  ).toMatchObject({ ok: true, registered: true });
  expect(
    JSON.parse(await readFile(join(directory, 'shortcuts.v1.json'), 'utf8')),
  ).toEqual(next);
  const closed = close.mock.calls.find(
    ([name]) => name === 'closed',
  )?.[1] as () => void;
  closed();
  await vi.waitFor(() => expect(keys.size).toBe(0));
  await registerGlobalShortcuts(window, frame.url, vi.fn());
  expect(keys.has(next.help)).toBe(true);
  expect(keys.has(DEFAULT_SHORTCUTS.help)).toBe(false);
  closed();
});
it('routes capture only through the native registry and rolls back a conflicting change', async () => {
  directory = await mkdtemp(join(tmpdir(), 't028-routing-'));
  mocks.directory = directory;
  mocks.register.mockReturnValue(true);
  mocks.nativeActive.mockReturnValue(true);
  let callback: (() => void) | undefined;
  mocks.nativeRegister.mockImplementation((_key: string, cb: () => void) => {
    callback = cb;
    return Promise.resolve(true);
  });
  const dispatch = vi.fn();
  const frame = { url: 'file:///test' };
  const contents = { mainFrame: frame };
  const window = {
    isDestroyed: () => false,
    webContents: contents,
    once: vi.fn(),
  } as unknown as BrowserWindow;
  await registerGlobalShortcuts(window, frame.url, dispatch);
  expect(
    mocks.register.mock.calls.map((call: unknown[]) => call[0]),
  ).not.toContain(DEFAULT_SHORTCUTS.capture);
  expect(mocks.nativeRegister).toHaveBeenCalledWith(
    DEFAULT_SHORTCUTS.capture,
    expect.any(Function),
  );
  callback?.();
  expect(dispatch).toHaveBeenCalledWith('capture');
  const handler = mocks.handle.mock.calls[0]?.[1] as (
    event: unknown,
    request: unknown,
  ) => Promise<unknown>;
  mocks.nativeRegister.mockResolvedValueOnce(false);
  const next = {
    ...DEFAULT_SHORTCUTS,
    capture: 'CommandOrControl+Alt+Shift+F7',
  };
  expect(
    await handler(
      { sender: contents, senderFrame: frame },
      { version: 1, action: 'save', shortcuts: next },
    ),
  ).toMatchObject({ ok: false, code: 'CONFLICT' });
  expect(mocks.nativeRegister).toHaveBeenLastCalledWith(
    DEFAULT_SHORTCUTS.capture,
    expect.any(Function),
  );
  expect(
    await handler(
      { sender: contents, senderFrame: frame },
      { version: 1, action: 'read' },
    ),
  ).toMatchObject({ ok: true, shortcuts: DEFAULT_SHORTCUTS });
});
