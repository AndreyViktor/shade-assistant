// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import type * as childProcess from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { captureSelectedWindow, listWindows } from './selectWindow';
import { fixtureAssertions } from './execNodeFixture';

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof childProcess>();
  const { execNodeFixture } = await import('./execNodeFixture');
  return { ...actual, execFile: execNodeFixture(actual.execFile) };
});

let directory = '';
afterEach(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
  directory = '';
});
async function helper(body: string) {
  directory = await mkdtemp(join(tmpdir(), 't028-picker-'));
  const path = join(directory, 'helper.cjs');
  await writeFile(path, body);
  return () => Promise.resolve(path);
}

it('lists bounded window metadata using the fixed operation and parent identity', async () => {
  const executable = await helper(
    `${fixtureAssertions(['--list-windows', String(process.pid)])}
    process.stdout.write(JSON.stringify([{ id: 42, owner: 1234, label: 'Janela sintética' }]));`,
  );
  await expect(
    listWindows(executable, new AbortController().signal),
  ).resolves.toEqual([{ id: 42, owner: 1234, label: 'Janela sintética' }]);
});

it('rejects malformed metadata and normalizes errors without exposing helper output', async () => {
  const executable = await helper(
    `process.stdout.write(JSON.stringify([{ id: 42, owner: 1234, label: 'x', unexpected: 'private' }]));`,
  );
  await expect(
    listWindows(executable, new AbortController().signal),
  ).rejects.toMatchObject({ code: 'capture-failed' });
});

it('passes only the selected numeric identity and validates the PNG frame', async () => {
  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ioAAAAASUVORK5CYII=';
  const executable = await helper(
    `${fixtureAssertions(['--capture-window', String(process.pid), '1234', '42'])}
    process.stdout.write(Buffer.from('${png}', 'base64'));`,
  );
  await expect(
    captureSelectedWindow(
      executable,
      { id: 42, owner: 1234, label: 'Janela sintética' },
      new AbortController().signal,
    ),
  ).resolves.toEqual(Buffer.from(png, 'base64'));
});
