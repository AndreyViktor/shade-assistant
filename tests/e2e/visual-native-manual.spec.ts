import { expect, test } from '@playwright/test';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { createTestApp } from './testApp';

test('captures an authorized synthetic external window via production review', async () => {
  test.skip(
    process.env['T028_NATIVE_VISUAL'] !== '1',
    'Manual authorized local capture',
  );
  const helper = resolve(
    'native/macos/.build/MeetingCopilotTranscriber.app/Contents/MacOS/MeetingCopilotTranscriber',
  );
  const target = spawn('/private/tmp/t028-synthetic-window', [], {
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const ready = new Promise<void>((resolveReady, reject) => {
    target.stdout.once('data', () => resolveReady());
    target.once('error', reject);
    target.once('exit', () => reject(new Error('Synthetic window exited')));
  });
  const fixture = await createTestApp({
    syntheticNative: 'silent',
    nativeVisualHelper: helper,
  });
  let app: Awaited<ReturnType<typeof fixture.launch>> | undefined;
  try {
    await ready;
    console.log('synthetic window ready');
    app = await fixture.launch();
    console.log('electron launched');
    const page = await app.firstWindow();
    console.log('electron window ready');
    await page
      .getByRole('button', { name: 'Iniciar transcrição local' })
      .click();
    await page
      .getByRole('button', { name: 'Iniciar transcrição', exact: true })
      .click();
    await page.getByRole('button', { name: 'Revisar captura' }).click();
    console.log('window selection opened');
    await page
      .getByRole('button', { name: /Meeting Copilot T028 synthetic window/ })
      .click();
    const original = page.getByRole('img', {
      name: 'Imagem original da janela',
    });
    await expect(original).toBeVisible();
    const pixel = await original.evaluate((element) => {
      const canvas = element as HTMLCanvasElement;
      const data = canvas
        .getContext('2d')
        ?.getImageData(
          Math.floor(canvas.width / 2),
          Math.floor(canvas.height / 2),
          1,
          1,
        ).data;
      return data ? [...data] : [];
    });
    expect(pixel[1]).toBeGreaterThan(180);
    expect(pixel[0]).toBeLessThan(80);
    expect(pixel[2]).toBeLessThan(80);
    expect(
      await app.evaluate(
        () =>
          (globalThis as typeof globalThis & { demoNetworkAttempts: number })
            .demoNetworkAttempts,
      ),
    ).toBe(0);
    await page.getByRole('button', { name: 'Cancelar revisão' }).click();
    await expect(original).toHaveCount(0);
  } finally {
    if (app) await app.close();
    target.kill();
    await fixture.cleanup();
  }
});
