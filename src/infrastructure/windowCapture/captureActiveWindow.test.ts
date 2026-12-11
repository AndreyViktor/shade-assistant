// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as childProcess from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  captureActiveWindow,
  isBoundedPng,
  WindowCaptureError,
} from './captureActiveWindow';
import { fixtureAssertions } from './execNodeFixture';

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof childProcess>();
  const { execNodeFixture } = await import('./execNodeFixture');
  return { ...actual, execFile: execNodeFixture(actual.execFile) };
});

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ioAAAAASUVORK5CYII=',
  'base64',
);
let directory = '';
afterEach(async () => {
  // Windows may briefly retain the terminated child's working-directory handle.
  if (directory)
    await rm(directory, { recursive: true, force: true, maxRetries: 5 });
  directory = '';
});
async function helper(body: string): Promise<string> {
  directory = await mkdtemp(join(tmpdir(), 't028-transport-'));
  const path = join(directory, 'helper.cjs');
  await writeFile(path, body);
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
      `${fixtureAssertions(['--capture-active-window', String(process.pid)])}
      process.stdout.write(Buffer.from('${png.toString('base64')}', 'base64'));`,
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
        `process.stderr.write('sensitive metadata', () => process.exit(${exitCode}));`,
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
    const path = await helper("process.stdout.write('invalid');");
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
    const path = await helper(`
      require('node:fs').writeFileSync('ready', String(process.pid));
      setTimeout(() => {}, 30_000);
    `);
    const controller = new AbortController();
    const pending = captureActiveWindow(
      () => Promise.resolve(path),
      controller.signal,
    );
    const ready = join(directory, 'ready');
    await Promise.all([
      expect(pending).rejects.toMatchObject({ code: 'aborted' }),
      expect
        .poll(() => readFile(ready, 'utf8').catch(() => ''), { timeout: 3_000 })
        .toMatch(/^\d+$/)
        .finally(() => controller.abort()),
    ]);
    const pid = Number(await readFile(ready, 'utf8'));
    await expect
      .poll(() => {
        try {
          process.kill(pid, 0);
          return 'running';
        } catch (error) {
          return (error as NodeJS.ErrnoException).code;
        }
      })
      .toBe('ESRCH');
  });
});
