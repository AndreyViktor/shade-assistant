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
const formats = [
  ['markdown', 'Markdown', 'md', '# Cópia da reunião\n\n## Conversa\n'],
  ['text', 'Texto', 'txt', 'Cópia da reunião\n\nConversa\n'],
  ['json', 'JSON', 'json', '{"incomplete":false,"transcript":[]}\n'],
] as const;

beforeEach(async () => {
  vi.clearAllMocks();
  directory = await mkdtemp(join(tmpdir(), 'session-copy-'));
});
afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

it.each(formats)(
  'offers the %s extension and leaves no file after cancellation or invalidation',
  async (format, label, extension, content) => {
    const filePath = join(directory, `escolha.${extension}`);
    const getContent = vi.fn(() => content);
    showSaveDialog.mockResolvedValueOnce({ canceled: true, filePath });
    expect(await saveSessionCopy(window, format, getContent)).toBe(false);
    expect(showSaveDialog).toHaveBeenCalledWith(window, {
      title: 'Salvar cópia da reunião',
      defaultPath: `conversa.${extension}`,
      filters: [{ name: label, extensions: [extension] }],
    });
    expect(getContent).not.toHaveBeenCalled();
    showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath });
    expect(await saveSessionCopy(window, format, () => undefined)).toBe(false);
    expect(await readdir(directory)).toEqual([]);
  },
);

it.each(formats)(
  'writes the exact %s preview privately to the chosen destination on retry',
  async (format, _label, extension, content) => {
    const filename = `Escolha com espaço.${extension}`;
    const filePath = join(directory, filename);
    await writeFile(filePath, 'Arquivo anterior.');
    showSaveDialog.mockResolvedValue({ canceled: false, filePath });
    vi.mocked(rename).mockRejectedValueOnce(new Error('Failed replacement'));
    await expect(
      saveSessionCopy(window, format, () => content),
    ).rejects.toThrow();
    expect(await readFile(filePath, 'utf8')).toBe('Arquivo anterior.');
    expect(await readdir(directory)).toEqual([filename]);
    expect(await saveSessionCopy(window, format, () => content)).toBe(true);
    expect(await readFile(filePath)).toEqual(Buffer.from(content));
    expect(await readdir(directory)).toEqual([filename]);
    if (process.platform !== 'win32')
      expect((await stat(filePath)).mode & 0o777).toBe(0o600);
  },
);
