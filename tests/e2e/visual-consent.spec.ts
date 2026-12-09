import { expect, test } from '@playwright/test';
import { createTestApp } from './testApp';

test('visual authorization is per session and can be revoked offline', async () => {
  test.skip(
    process.platform !== 'darwin',
    'Apple Local selection requires macOS',
  );
  const fixture = await createTestApp({
    denyNetwork: true,
    syntheticNative: 'reconciliation',
  });
  const app = await fixture.launch();
  try {
    const page = await app.firstWindow();
    const read = () =>
      page.evaluate(() =>
        window.meetingCopilot.session({ version: 15, action: 'read' }),
      );
    await page
      .getByRole('button', { name: 'Iniciar transcrição local' })
      .click();
    const option = page.getByRole('checkbox', {
      name: /Autorizar análise visual por atalho/,
    });
    await expect(option).not.toBeChecked();
    await expect(
      page.getByText(/captura permanece local nesta versão/),
    ).toBeVisible();
    await option.check();
    await page
      .getByRole('button', { name: 'Iniciar transcrição', exact: true })
      .click();
    await expect(
      page.getByRole('button', { name: 'Revogar autorização visual' }),
    ).toBeVisible();
    expect(await read()).toMatchObject({
      ok: true,
      session: { visualShortcut: true },
    });
    await page
      .getByRole('button', { name: 'Revogar autorização visual' })
      .click();
    await expect(
      page.getByRole('button', { name: 'Revogar autorização visual' }),
    ).toHaveCount(0);
    expect(await read()).not.toHaveProperty('session.visualShortcut');
    await page.getByRole('button', { name: 'Parar' }).click();
    expect(await read()).not.toHaveProperty('session.visualShortcut');
    expect(
      await app.evaluate(
        () =>
          (globalThis as typeof globalThis & { demoNetworkAttempts: number })
            .demoNetworkAttempts,
      ),
    ).toBe(0);
  } finally {
    await app.close();
    await fixture.cleanup();
  }
});
