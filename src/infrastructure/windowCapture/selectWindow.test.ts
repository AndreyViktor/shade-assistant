// @vitest-environment node
import { afterEach, expect, it } from 'vitest';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { captureSelectedWindow, listWindows } from './selectWindow';

let directory = '';
afterEach(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
  directory = '';
});
async function helper(body: string) {
  directory = await mkdtemp(join(tmpdir(), 't028-picker-'));
  const path = join(directory, 'helper');
  await writeFile(path, `#!/bin/sh\n${body}\n`);
  await chmod(path, 0o700);
  return () => Promise.resolve(path);
}

it('lists bounded window metadata using the fixed operation and parent identity', async () => {
  const executable = await helper(
    `test "$1" = --list-windows && test "$2" = ${process.pid} && printf '%s' '[{"id":42,"owner":1234,"label":"Janela sintética"}]'`,
  );
  await expect(
    listWindows(executable, new AbortController().signal),
  ).resolves.toEqual([{ id: 42, owner: 1234, label: 'Janela sintética' }]);
});

it('rejects malformed metadata and normalizes errors without exposing helper output', async () => {
  const executable = await helper(
    `printf '%s' '[{"id":42,"owner":1234,"label":"x","unexpected":"private"}]'`,
  );
  await expect(
    listWindows(executable, new AbortController().signal),
  ).rejects.toMatchObject({ code: 'capture-failed' });
});

it('passes only the selected numeric identity and validates the PNG frame', async () => {
  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ioAAAAASUVORK5CYII=';
  const executable = await helper(
    `test "$1" = --capture-window && test "$2" = ${process.pid} && test "$3" = 1234 && test "$4" = 42 && printf '%s' '${png}' | /usr/bin/base64 -D`,
  );
  await expect(
    captureSelectedWindow(
      executable,
      { id: 42, owner: 1234, label: 'Janela sintética' },
      new AbortController().signal,
    ),
  ).resolves.toEqual(Buffer.from(png, 'base64'));
});
