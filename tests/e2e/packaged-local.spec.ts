import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

test('opens the local package and checks its real helper without capture', async () => {
  const packagePath = process.env.MEETING_COPILOT_LOCAL_PACKAGE;
  test.skip(
    process.platform !== 'darwin' || !packagePath,
    'Requires local macOS package',
  );
  if (!packagePath) throw new Error('Missing local package');
  const profile = await mkdtemp(join(tmpdir(), 'meeting-copilot-package-'));
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key, value]) =>
        value !== undefined &&
        ![
          'OPENAI_API_KEY',
          'ELECTRON_RUN_AS_NODE',
          'ELECTRON_RENDERER_URL',
        ].includes(key),
    ),
  ) as Record<string, string>;
  const app = await electron.launch({
    executablePath: join(
      resolve(packagePath),
      'Contents/MacOS/Meeting Copilot',
    ),
    args: [`--user-data-dir=${profile}`],
    env,
  });
  try {
    expect(await app.evaluate(({ app }) => app.isPackaged)).toBe(true);
    const page = await app.firstWindow();
    await page
      .getByRole('button', { name: 'Preferências', exact: true })
      .click();
    await page.getByRole('button', { name: /Permissões e prontidão/ }).click();
    await page.getByRole('button', { name: 'Verificar prontidão' }).click();
    const readiness = page.getByRole('region', { name: 'Prontidão da sessão' });
    await expect(readiness).toContainText('MeetingCopilotTranscriber');
    await expect(readiness).toContainText('sem identificador de equipe');
    expect(
      await page.evaluate(() =>
        window.meetingCopilot.session({ version: 15, action: 'read' }),
      ),
    ).toMatchObject({ session: { phase: 'idle' } });
  } finally {
    await app.close();
    await rm(profile, { recursive: true, force: true });
  }
});
