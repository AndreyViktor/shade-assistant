import { lstat, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SessionCopyReview } from '../../contracts/meeting/sessionCopy';

/** Only called with a main-generated session ID after successful capture shutdown. */
export async function archiveSessionCopy(
  root: string,
  review: SessionCopyReview,
): Promise<void> {
  const parent = join(root, 'conversas');
  await mkdir(parent, { recursive: true, mode: 0o700 });
  if (!(await lstat(parent)).isDirectory())
    throw new Error('Invalid archive directory');
  const directory = join(parent, review.id);
  await mkdir(directory, { mode: 0o700 });
  const options = { mode: 0o600, flag: 'wx' };
  try {
    await writeFile(
      join(directory, 'transcricao.json'),
      JSON.stringify(
        {
          incomplete: review.incomplete,
          transcript: review.transcript,
        },
        null,
        2,
      ),
      options,
    );
    await writeFile(
      join(directory, 'cartoes.json'),
      JSON.stringify(
        {
          incomplete: review.incomplete,
          suggestions: review.suggestions,
        },
        null,
        2,
      ),
      options,
    );
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}
