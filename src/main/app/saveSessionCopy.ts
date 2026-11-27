import { dialog, type BrowserWindow } from 'electron';
import {
  COPY_FORMAT_LABELS,
  type CopyFormat,
} from '../../contracts/meeting/sessionCopy';
import { writePrivateFile } from '../../infrastructure/settings/privateFile';

const extensions: Record<CopyFormat, string> = {
  markdown: 'md',
  text: 'txt',
  json: 'json',
};

/** Fetch the authorized selection only after the user has picked a destination. */
export async function saveSessionCopy(
  window: BrowserWindow,
  format: CopyFormat,
  getContent: () => string | undefined,
): Promise<boolean> {
  const extension = extensions[format];
  const choice = await dialog.showSaveDialog(window, {
    title: 'Salvar cópia da reunião',
    defaultPath: `conversa.${extension}`,
    filters: [{ name: COPY_FORMAT_LABELS[format], extensions: [extension] }],
  });
  if (choice.canceled || !choice.filePath || window.isDestroyed()) return false;
  const content = getContent();
  if (content === undefined) return false;
  await writePrivateFile(choice.filePath, content);
  return true;
}
