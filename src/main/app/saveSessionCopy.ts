import { dialog, type BrowserWindow } from 'electron';
import { writePrivateFile } from '../../infrastructure/settings/privateFile';

/** Fetch the authorized selection only after the user has picked a destination. */
export async function saveSessionCopy(
  window: BrowserWindow,
  getMarkdown: () => string | undefined,
): Promise<boolean> {
  const choice = await dialog.showSaveDialog(window, {
    title: 'Salvar cópia da reunião',
    defaultPath: 'conversa.md',
    filters: [{ name: 'Markdown', extensions: ['md'] }],
  });
  if (choice.canceled || !choice.filePath || window.isDestroyed()) return false;
  const markdown = getMarkdown();
  if (markdown === undefined) return false;
  await writePrivateFile(choice.filePath, markdown);
  return true;
}
