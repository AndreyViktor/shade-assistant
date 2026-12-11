import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import type { SessionCopyReview } from '../../contracts/meeting/sessionCopy';
import { assertPrivateFiles } from '../../infrastructure/settings/assertPrivateFile.test-support';
import { archiveSessionCopy } from './archiveSessionCopy';

it('creates a private pair per session, flags limits and preserves existing files on collision', async () => {
  const root = await mkdtemp(join(tmpdir(), 'archive-copy-'));
  const review: SessionCopyReview = {
    phase: 'review',
    id: 'sessao',
    incomplete: true,
    transcript: [],
    suggestions: [],
    results: { items: [] },
  };
  try {
    await archiveSessionCopy(root, review);
    await expect(
      archiveSessionCopy(root, { ...review, incomplete: false }),
    ).rejects.toMatchObject({ code: 'EEXIST' });
    const directory = join(root, 'conversas', review.id);
    await assertPrivateFiles(
      join(directory, 'transcricao.json'),
      join(directory, 'cartoes.json'),
    );
    for (const [file, section] of [
      ['transcricao.json', 'transcript'],
      ['cartoes.json', 'suggestions'],
    ] as const) {
      const path = join(directory, file);
      expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({
        incomplete: true,
        [section]: [],
      });
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 15_000); // Includes a Windows ACL subprocess on cold start.
