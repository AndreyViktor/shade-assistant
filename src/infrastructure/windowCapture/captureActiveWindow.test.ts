// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  captureActiveWindow,
  isBoundedPng,
  WindowCaptureError,
} from './captureActiveWindow';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ioAAAAASUVORK5CYII=',
  'base64',
);
let directory = '';
afterEach(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
  directory = '';
});
async function helper(body: string): Promise<string> {
  directory = await mkdtemp(join(tmpdir(), 't028-transport-'));
  const path = join(directory, 'helper');
  await writeFile(path, `#!/bin/sh\n${body}\n`);
  await chmod(path, 0o700);
  return path;
}

describe('window capture transport', () => {
  it('accepts only bounded PNG frames and rejects truncation, extra bytes and invalid dimensions', () => {
    expect(isBoundedPng(png)).toBe(true);
    expect(isBoundedPng(png.subarray(0, -1))).toBe(false);
    expect(isBoundedPng(Buffer.concat([png, Buffer.from([0])]))).toBe(false);
    const huge = Buffer.from(png);
    huge.writeUInt32BE(8193, 16);
    expect(isBoundedPng(huge)).toBe(false);
    const zero = Buffer.from(png);
    zero.writeUInt32BE(0, 20);
    expect(isBoundedPng(zero)).toBe(false);
  });
  it('passes only the fixed operation and parent PID and returns image bytes in memory', async () => {
    const path = await helper(
      `test "$1" = --capture-active-window && test "$2" = ${process.pid} && printf '%s' '${png.toString('base64')}' | /usr/bin/base64 -D`,
    );
    expect(
      await captureActiveWindow(
        () => Promise.resolve(path),
        new AbortController().signal,
      ),
    ).toEqual(png);
  });
  it.each([
    [77, 'permission-required'],
    [69, 'window-unavailable'],
    [75, 'image-too-large'],
    [70, 'capture-failed'],
  ] as const)(
    'normalizes helper exit %i without exposing stderr',
    async (exitCode, expected) => {
      const path = await helper(
        `printf 'sensitive metadata' >&2; exit ${exitCode}`,
      );
      await expect(
        captureActiveWindow(
          () => Promise.resolve(path),
          new AbortController().signal,
        ),
      ).rejects.toMatchObject({
        code: expected,
        message: `Window capture failed: ${expected}`,
      });
    },
  );
  it('rejects malformed output and already-aborted requests', async () => {
    const path = await helper('printf invalid');
    await expect(
      captureActiveWindow(
        () => Promise.resolve(path),
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: 'capture-failed' });
    const controller = new AbortController();
    controller.abort();
    await expect(
      captureActiveWindow(() => Promise.resolve(path), controller.signal),
    ).rejects.toEqual(new WindowCaptureError('aborted'));
  });
  it('terminates a running helper when the session aborts', async () => {
    const path = await helper('exec /bin/sleep 30');
    const controller = new AbortController();
    const pending = captureActiveWindow(
      () => Promise.resolve(path),
      controller.signal,
    );
    setTimeout(() => controller.abort(), 50);
    await expect(pending).rejects.toMatchObject({ code: 'aborted' });
  });
});
