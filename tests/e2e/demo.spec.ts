import { expect, test } from '@playwright/test';
import { createTestApp } from './testApp';

test('plays the offline demo with session-only speaker names and simulated suggestions', async () => {
  test.setTimeout(60000);
  const fixture = await createTestApp({ denyNetwork: true, denyCapture: true });
  const app = await fixture.launch();
  try {
    const page = await app.firstWindow();
    const preferences = page.getByRole('button', {
      name: 'Preferências',
      exact: true,
    });
    const diagnostics = page.getByRole('button', { name: /Diagnóstico/ });
    await preferences.click();
    await diagnostics.click();
    await page.getByText('Diagnóstico · DEMO offline').click();
    const start = page.getByRole('button', { name: 'Iniciar DEMO' });
    await expect(start).toBeEnabled();
    expect(
      await page.evaluate(() => window.meetingCopilot.getSettings()),
    ).toMatchObject({ ok: true, settings: { credential: 'missing' } });
    expect(await app.evaluate(() => 'OPENAI_API_KEY' in process.env)).toBe(
      false,
    );
    await start.click();
    const preview = page.getByRole('region', { name: 'Roteiro DEMO' });
    await expect(
      preview.getByText('Vamos revisar a migração do módulo de relatórios.'),
    ).toBeVisible();
    await expect(
      preview.getByText(/Fonte simulada: microfone · pt-BR/),
    ).toBeVisible();
    await expect(
      preview.getByText('Nenhuma sugestão neste momento.'),
    ).toBeVisible();
    await expect(
      preview.getByText('Que riscos precisamos avaliar antes da migração?'),
    ).toBeVisible();
    await expect(
      preview.getByText(/Fonte simulada: sistema · pt-BR/),
    ).toBeVisible();
    await expect(preview.getByText('Pessoa 1', { exact: true })).toBeVisible();
    await expect(
      preview.getByText(/Pergunte quais dependências/),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Pausar' }).click();
    const paused = await page.evaluate(() =>
      window.meetingCopilot.session({ version: 15, action: 'read' }),
    );
    await expect(preview.getByText(/Roteiro pausado/)).toBeVisible();
    const editNames = page.getByText('Nomes dos oradores nesta demo', {
      exact: true,
    });
    await editNames.click();
    const name = page.getByRole('textbox', { name: 'Nome da Pessoa 1' });
    await name.fill('Bia');
    await expect(preview.getByText('Bia', { exact: true })).toBeVisible();
    await page.screenshot({ path: 'test-results/demo.png' });
    await page.getByRole('button', { name: 'Voltar às preferências' }).click();
    await page.getByRole('button', { name: 'Voltar ao painel' }).click();
    await expect(preview).toHaveCount(0);
    await preferences.click();
    await diagnostics.click();
    await expect(preview.getByText('Bia', { exact: true })).toBeVisible();
    // Deliberately wait beyond a complete stage to verify real timer cancellation.
    await page.waitForTimeout(3200);
    expect(
      await page.evaluate(() =>
        window.meetingCopilot.session({ version: 15, action: 'read' }),
      ),
    ).toEqual(paused);
    await page.getByRole('button', { name: 'Retomar' }).click();
    await expect(preview.getByText(/Confirme quem acompanhará/)).toBeVisible();
    await expect(
      preview.getByText('Antes de migrar, precisamos'),
    ).toBeVisible();
    await expect(preview.getByText('Bia', { exact: true })).toBeVisible();
    await expect(
      preview.getByText('validar os testes de regressão.'),
    ).toBeVisible();
    await expect(preview.getByText('Pessoa 2', { exact: true })).toBeVisible();
    await expect(
      preview.getByText('Vozes sobrepostas', { exact: true }),
    ).toBeVisible();
    await expect(preview.getByText('Sistema', { exact: true })).toBeVisible();
    await expect(preview.getByText(/Roteiro concluído/)).toBeVisible();
    await page.getByRole('button', { name: 'Parar' }).click();
    await expect(preview).toHaveCount(0);
    expect(
      await page.evaluate(() =>
        window.meetingCopilot.session({ version: 15, action: 'read' }),
      ),
    ).toMatchObject({
      demo: { transcript: null, suggestions: [], completed: false },
    });
    await start.click();
    await expect(
      preview.getByText('Vamos revisar a migração do módulo de relatórios.'),
    ).toBeVisible();
    await expect(preview.getByText('Pessoa 1', { exact: true })).toBeVisible();
    await expect(preview.getByText('Bia', { exact: true })).toHaveCount(0);
    await page.reload();
    await expect(
      page.getByRole('status').filter({ hasText: /^Encerrada$/ }),
    ).toBeVisible();
    await expect(preview).toHaveCount(0);
    expect(
      await app.evaluate(() => ({
        capture: Reflect.get(globalThis, 'captureAttempts') as unknown,
        network: Reflect.get(globalThis, 'demoNetworkAttempts') as unknown,
      })),
    ).toEqual({ capture: 0, network: 0 });
  } finally {
    await app.close();
    await fixture.cleanup();
  }
});
