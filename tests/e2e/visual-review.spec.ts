import { expect, test } from '@playwright/test';
import { createTestApp } from './testApp';

test('reviews a controlled local window through the normal UI and clears it with session changes', async () => {
  test.skip(
    process.platform !== 'darwin',
    'Apple Local selection requires macOS',
  );
  const fixture = await createTestApp({
    denyNetwork: true,
    denyCapture: true,
    syntheticNative: 'silent',
    syntheticVisual: true,
  });
  const app = await fixture.launch();
  try {
    const page = await app.firstWindow();
    await page
      .getByRole('button', { name: 'Iniciar transcrição local' })
      .click();
    await page
      .getByRole('checkbox', { name: /Autorizar análise visual por atalho/ })
      .check();
    await page
      .getByRole('button', { name: 'Iniciar transcrição', exact: true })
      .click();
    const open = async () => {
      await page.getByRole('button', { name: 'Revisar captura' }).click();
      await page.getByRole('button', { name: 'Janela sintética' }).click();
      await expect(
        page.getByRole('img', { name: 'Imagem original da janela' }),
      ).toBeVisible();
    };
    await open();
    const crop = page.getByRole('group', { name: 'Recorte' });
    await crop.getByLabel('Esquerda').fill('1');
    await crop.getByLabel('Largura').fill('2');
    await page
      .getByRole('group', { name: 'Área a ocultar' })
      .getByLabel('Esquerda')
      .fill('1');
    await page.getByRole('button', { name: 'Adicionar ocultação' }).click();
    const output = await page
      .getByRole('img', { name: 'Prévia recortada e com ocultações' })
      .evaluate((element) => {
        const canvas = element as HTMLCanvasElement;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas unavailable');
        return {
          width: canvas.width,
          height: canvas.height,
          pixels: [
            ...context.getImageData(0, 0, canvas.width, canvas.height).data,
          ],
        };
      });
    expect(output).toEqual({
      width: 2,
      height: 2,
      pixels: [
        0, 0, 0, 255, 0, 0, 255, 255, 255, 0, 255, 255, 0, 255, 255, 255,
      ],
    });
    await page.getByRole('button', { name: 'Cancelar revisão' }).click();
    await expect(
      page.getByRole('img', { name: 'Imagem original da janela' }),
    ).toHaveCount(0);
    await open();
    await page.getByRole('button', { name: 'Pausar', exact: true }).click();
    await expect(
      page.getByRole('img', { name: 'Imagem original da janela' }),
    ).toHaveCount(0);
    await page.getByRole('button', { name: 'Retomar' }).click();
    await open();
    await page
      .getByRole('button', { name: 'Revogar autorização visual' })
      .click();
    await expect(
      page.getByRole('img', { name: 'Imagem original da janela' }),
    ).toHaveCount(0);
    await open();
    await page.getByRole('button', { name: 'Parar', exact: true }).click();
    await expect(
      page.getByRole('img', { name: 'Imagem original da janela' }),
    ).toHaveCount(0);
    await page
      .getByRole('button', { name: 'Iniciar transcrição local' })
      .click();
    await page
      .getByRole('button', { name: 'Iniciar transcrição', exact: true })
      .click();
    await open();
    await page.reload();
    await expect(
      page.getByRole('img', { name: 'Imagem original da janela' }),
    ).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const result = await window.meetingCopilot.session({
            version: 15,
            action: 'read',
          });
          return result.ok ? result.session.phase : 'error';
        }),
      )
      .toBe('stopped');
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
