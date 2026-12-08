import { lstat, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import type { SessionCopyReview } from '../../contracts/meeting/sessionCopy';
import type { ReplayArchive } from '../../core/meeting/SessionReplay';
import { writePrivateFile } from '../../infrastructure/settings/privateFile';

function promptVersion(body: string | null): string | null {
  if (body === null) return null;
  try {
    const request: unknown = JSON.parse(body);
    if (
      typeof request === 'object' &&
      request &&
      'instructions' in request &&
      typeof request.instructions === 'string'
    )
      return (
        'sha256:' +
        createHash('sha256').update(request.instructions).digest('hex')
      );
  } catch {
    // A provider without serialized instructions has no replayable prompt version.
  }
  return null;
}

/** Only called with a main-generated session ID after successful capture shutdown. */
export async function archiveSessionCopy(
  root: string,
  review: SessionCopyReview,
  replay?: ReplayArchive,
): Promise<void> {
  const parent = join(root, 'conversas');
  await mkdir(parent, { recursive: true, mode: 0o700 });
  if (!(await lstat(parent)).isDirectory())
    throw new Error('Invalid archive directory');
  const directory = join(parent, review.id);
  await mkdir(directory, { mode: 0o700 });
  const options = { mode: 0o600, flag: 'wx' };
  try {
    if (replay) {
      await writePrivateFile(
        join(directory, 'sessao.json'),
        JSON.stringify(
          {
            schema: 'meeting-copilot.session-evaluation.v1',
            sessionId: review.id,
            incomplete: review.incomplete || replay.incomplete,
            transcript: review.transcript,
            attempts: replay.attempts.map((attempt) => ({
              ...attempt,
              promptVersion: promptVersion(attempt.requestBody),
            })),
            cards: replay.cards,
            feedback: replay.feedback,
          },
          null,
          2,
        ) + '\n',
      );
      return;
    }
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
