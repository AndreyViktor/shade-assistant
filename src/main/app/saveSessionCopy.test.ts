// @vitest-environment node
import {
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BrowserWindow, SaveDialogReturnValue } from 'electron';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { saveSessionCopy } from './saveSessionCopy';

const showSaveDialog = vi.hoisted(() =>
  vi.fn<() => Promise<SaveDialogReturnValue>>(),
);
vi.mock('electron', () => ({ dialog: { showSaveDialog } }));
vi.mock(import('node:fs/promises'), async (load) => {
  const fs = await load();
  return { ...fs, rename: vi.fn(fs.rename) };
});

let directory: string;
const window = { isDestroyed: () => false } as BrowserWindow;
const markdown =
  '# Cópia da reunião\n\n## Conversa\n\n    <p>Fala sintética</p>\n';

beforeEach(async () => {
  vi.clearAllMocks();
  directory = await mkdtemp(join(tmpdir(), 'session-copy-'));
});
afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

it('leaves no file after a cancelled dialog or invalidated review', async () => {
  const filePath = join(directory, 'conversa.md');
  const getMarkdown = vi.fn(() => markdown);
  showSaveDialog.mockResolvedValueOnce({ canceled: true, filePath });
  expect(await saveSessionCopy(window, getMarkdown)).toBe(false);
  expect(getMarkdown).not.toHaveBeenCalled();
  showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath });
  expect(await saveSessionCopy(window, () => undefined)).toBe(false);
  expect(await readdir(directory)).toEqual([]);
});

it('keeps the old file after a failed replacement and writes the exact preview with private permissions on retry', async () => {
  const filePath = join(directory, 'conversa.md');
  await writeFile(filePath, 'Arquivo anterior.');
  showSaveDialog.mockResolvedValue({ canceled: false, filePath });
  vi.mocked(rename).mockRejectedValueOnce(new Error('Failed replacement'));
  await expect(saveSessionCopy(window, () => markdown)).rejects.toThrow();
  expect(await readFile(filePath, 'utf8')).toBe('Arquivo anterior.');
  expect(await readdir(directory)).toEqual(['conversa.md']);
  expect(await saveSessionCopy(window, () => markdown)).toBe(true);
  expect(await readFile(filePath)).toEqual(Buffer.from(markdown));
  expect(await readdir(directory)).toEqual(['conversa.md']);
  if (process.platform !== 'win32')
    expect((await stat(filePath)).mode & 0o777).toBe(0o600);
});
