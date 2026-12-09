import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestApp } from './testApp';

test('previews private diagnostics offline without starting capture', async () => {
  test.skip(process.platform !== 'darwin', 'Synthetic helper runs on macOS');
  const fixture = await createTestApp({ syntheticNative: true });
  const helper = join(
    fixture.directory,
    'native/macos/.build/MeetingCopilotTranscriber.app/Contents/MacOS/MeetingCopilotTranscriber',
  );
  const calls = join(fixture.directory, 'diagnostic-helper-calls');
  const item = { state: 'not-requested', detail: 'exact' };
  const report = {
    reportVersion: 1,
    scope: 'session-preflight-no-capture',
    owner: { capture: 'MeetingCopilotTranscriber', host: 'Meeting Copilot' },
    microphone: item,
    systemAudio: { state: 'denied', detail: 'screen-preflight-ambiguous' },
    speechRecognition: item,
    helper: { state: 'allowed', detail: 'exact' },
    helperIdentity: {
      process: 'MeetingCopilotTranscriber',
      bundleIdentifier: 'local.meetingcopilot.transcriber',
      signingIdentifier: 'local.meetingcopilot.transcriber',
      signature: 'no-team',
    },
  };
  await writeFile(
    helper,
    `#!${process.execPath}\nif (process.argv.length !== 3 || process.argv[2] !== '--readiness') process.exit(2);\nrequire('node:fs').appendFileSync(${JSON.stringify(calls)}, 'check\\n');\nprocess.stdout.write(${JSON.stringify(JSON.stringify(report))});\n`,
    { mode: 0o700 },
  );
  const app = await fixture.launch();
  try {
    const page = await app.firstWindow();
    await page
      .getByRole('button', { name: 'Preferências', exact: true })
      .click();
    await page.getByRole('button', { name: /Diagnóstico/ }).click();
    const diagnostics = page.getByRole('region', {
      name: 'Diagnóstico privado',
    });
    await expect(
      diagnostics.getByRole('button', { name: 'Salvar diagnóstico' }),
    ).toHaveCount(0);
    await diagnostics
      .getByRole('button', { name: 'Gerar prévia do diagnóstico' })
      .click();
    const preview = diagnostics.getByLabel('Prévia do diagnóstico');
    await expect(preview).toContainText('not-requested');
    await expect(preview).toContainText('runAsNode');
    await expect(preview).toContainText('no-team');
    await expect(
      diagnostics.getByRole('button', { name: 'Salvar diagnóstico' }),
    ).toBeVisible();
    expect(await readFile(calls, 'utf8')).toBe('check\n');
    expect(
      await app.evaluate((): unknown =>
        Reflect.get(globalThis, 'demoNetworkAttempts'),
      ),
    ).toBe(0);
    expect(
      await page.evaluate(() =>
        window.meetingCopilot.session({ version: 15, action: 'read' }),
      ),
    ).toMatchObject({ session: { phase: 'idle' } });
  } finally {
    await app.close();
    await fixture.cleanup();
  }
});
