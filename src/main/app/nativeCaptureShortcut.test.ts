// @vitest-environment node
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { afterEach, expect, it, vi } from 'vitest';
import { createNativeCaptureShortcut } from './nativeCaptureShortcut';

const mocks = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock('node:child_process', () => ({ spawn: mocks.spawn }));
class FakeChild extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  exitCode: number | null = null;
  signalCode: string | null = null;
  kill = vi.fn(() => {
    this.exitCode = 0;
    this.emit('exit', 0);
    return true;
  });
  constructor() {
    super();
    this.stdin.on('finish', () => {
      this.exitCode = 0;
      this.emit('exit', 0);
    });
  }
}
afterEach(() => vi.clearAllMocks());
it('waits for native readiness, dispatches bounded events, and suppresses callbacks after cleanup', async () => {
  const child = new FakeChild();
  mocks.spawn.mockReturnValue(child);
  const capture = createNativeCaptureShortcut(() =>
    Promise.resolve('/tmp/helper'),
  );
  const callback = vi.fn();
  const pending = capture.register('CommandOrControl+Alt+Shift+F8', callback);
  await vi.waitFor(() => expect(mocks.spawn).toHaveBeenCalledOnce());
  expect(mocks.spawn.mock.calls[0]?.[1]).toEqual([
    '--capture-hotkey',
    String(process.pid),
    '8',
  ]);
  child.stdout.write('rea');
  child.stdout.write('dy\npress\n');
  expect(await pending).toBe(true);
  expect(callback).toHaveBeenCalledOnce();
  await capture.clear();
  child.stdout.write('press\n');
  expect(callback).toHaveBeenCalledOnce();
  expect(capture.isActive()).toBe(false);
});
it('rejects conflicts, invalid protocol, and a cancelled resolution without dispatch', async () => {
  const child = new FakeChild();
  mocks.spawn.mockReturnValue(child);
  const capture = createNativeCaptureShortcut(() =>
    Promise.resolve('/tmp/helper'),
  );
  const callback = vi.fn();
  const pending = capture.register('CommandOrControl+Alt+Shift+F8', callback);
  await vi.waitFor(() => expect(mocks.spawn).toHaveBeenCalledOnce());
  child.stdout.write('press\n');
  expect(await pending).toBe(false);
  expect(callback).not.toHaveBeenCalled();
  expect(child.kill).toHaveBeenCalled();
  expect(await capture.register('A', callback)).toBe(false);
  let resolve!: (path: string) => void;
  const delayed = createNativeCaptureShortcut(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  const cancelled = delayed.register('CommandOrControl+Alt+Shift+F8', callback);
  await vi.waitFor(() => expect(resolve).toBeDefined());
  await delayed.clear();
  resolve('/tmp/helper');
  expect(await cancelled).toBe(false);
  expect(mocks.spawn).toHaveBeenCalledOnce();
});
