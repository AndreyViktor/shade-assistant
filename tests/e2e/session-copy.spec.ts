import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestApp } from './testApp';

test('reviews a long reconciled conversation, then writes exactly the selected Markdown locally', async () => {
  test.skip(process.platform !== 'darwin', 'Apple Local requires macOS');
  const fixture = await createTestApp({
    syntheticNative: 'copy',
    syntheticSuggestions: true,
  });
  const destination = join(fixture.directory, 'reuniao.md');
  const existing = join(fixture.directory, 'anterior.md');
  const app = await fixture.launch();
  try {
    // Only replace destination selection. The real writer runs on a private temporary directory.
    await writeFile(existing, 'Arquivo anterior.');
    await app.evaluate(
      ({ dialog }, paths) => {
        const destinations = ['', ...paths];
        dialog.showSaveDialog = () => {
          const filePath = destinations.shift();
          if (filePath === undefined) throw new Error('Unexpected save');
          return Promise.resolve({ canceled: !filePath, filePath });
        };
      },
      [join(existing, 'invalido.md'), destination],
    );
    const page = await app.firstWindow();
    const start = page.getByRole('button', {
      name: 'Iniciar transcrição local',
    });
    await start.click();
    const copyChoice = page.getByRole('checkbox', { name: /Preparar cópia/ });
    await expect(copyChoice).not.toBeChecked();
    await copyChoice.check();
    const cloudChoice = page.getByRole('checkbox', {
      name: /Adicionar sugestões de IA/,
    });
    await expect(cloudChoice).not.toBeChecked();
    await cloudChoice.check();
    await page.getByLabel('Limite de pedidos de sugestão').fill('1');
    await page.getByRole('button', { name: 'Iniciar com sugestões' }).click();

    const log = page.getByRole('log', { name: 'Falas recentes' });
    await expect(log.locator('.transcript-segment')).toHaveCount(12);
    await expect(log).not.toContainText('primeiro ponto');
    const cards = page.getByRole('region', { name: 'Sugestões da reunião' });
    await expect(cards.getByRole('article')).toHaveCount(8);
    await cards
      .getByRole('button', { name: 'Descartar: Sugestão sintética 01' })
      .click();
    await expect(cards.getByRole('article')).toHaveCount(7);
    await page.getByRole('button', { name: 'Pausar' }).click();
    await expect(page.getByText('Cópia em memória neste Mac.')).toBeVisible();
    await page.getByRole('button', { name: 'Retomar' }).click();
    await page.getByRole('button', { name: 'Desativar sugestões' }).click();
    await expect(
      page.getByRole('button', { name: 'Excluir cartões da cópia' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Parar' }).click();

    const review = page.getByRole('region', { name: 'Revisar cópia' });
    await expect(review.getByRole('heading')).toBeFocused();
    const read = () =>
      page.evaluate(() =>
        window.meetingCopilot.session({ version: 13, action: 'read' }),
      );
    expect(await read()).toMatchObject({
      session: {
        phase: 'stopped',
        consent: { capture: false, context: false },
      },
      local: null,
      suggestions: { status: 'disabled' },
      copy: { phase: 'review' },
    });
    const preview = review.getByRole('region', { name: 'Prévia do Markdown' });
    const both = await preview.textContent();
    expect(both).toContain(
      'Precisamos revisar o primeiro ponto fictício hoje.',
    );
    expect(both).not.toContain('Precisamos revisar o primeiro ponto fictício.');
    expect(both).toContain('Qual é o prazo do projeto fictício Aurora?');
    expect(both).toContain('Registro sintético 13.');
    expect(both).toContain('![Figura](https://example.invalid/figura)');
    expect(both).toContain('<img src="https://example.invalid/sintetico">');
    await expect(preview.locator('img, a')).toHaveCount(0);
    expect(both).toContain('Sugestão sintética 02');
    expect(both).not.toContain('Sugestão sintética 01');

    const transcript = review.getByRole('checkbox', { name: 'Conversa' });
    const suggestions = review.getByRole('checkbox', { name: 'Sugestões' });
    const save = review.getByRole('button', { name: 'Salvar Markdown' });
    await transcript.uncheck();
    await expect(preview).not.toContainText('## Conversa');
    await expect(preview).toContainText('Sugestão sintética 02');
    await suggestions.uncheck();
    await expect(save).toBeDisabled();
    await transcript.check();
    const expected = await preview.textContent();
    expect(expected).toContain('## Conversa');
    expect(expected).not.toContain('## Sugestões');
    await save.click();
    await expect(page.getByText(/Salvamento cancelado/)).toBeVisible();
    await expect(stat(destination)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await preview.textContent()).toBe(expected);
    await save.click();
    await expect(review.getByRole('alert')).toContainText(
      'Não foi possível gravar o arquivo',
    );
    expect(await readFile(existing, 'utf8')).toBe('Arquivo anterior.');
    expect(await preview.textContent()).toBe(expected);
    await save.click();
    await expect(page.getByText('Arquivo Markdown salvo.')).toBeVisible();
    expect(await readFile(destination, 'utf8')).toBe(expected);
    expect((await stat(destination)).mode & 0o777).toBe(0o600);
    await expect(review).toHaveCount(0);
    expect(await read()).not.toHaveProperty('copy');
    await start.click();
    await expect(copyChoice).not.toBeChecked();
    await expect(cloudChoice).not.toBeChecked();
    expect(
      await app.evaluate(
        () => Reflect.get(globalThis, 'demoNetworkAttempts') as unknown,
      ),
    ).toBe(0);
  } finally {
    await app.close();
    await fixture.cleanup();
  }
});

test('default, disabled and discarded copies leave no file or pending review', async () => {
  test.skip(process.platform !== 'darwin', 'Apple Local requires macOS');
  const fixture = await createTestApp({ syntheticNative: 'suggestions' });
  const destination = join(fixture.directory, 'inesperado.md');
  const app = await fixture.launch();
  try {
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = () =>
        Promise.resolve({ canceled: false, filePath });
    }, destination);
    const page = await app.firstWindow();
    const choice = page.getByRole('checkbox', { name: /Preparar cópia/ });
    const review = page.getByRole('region', { name: 'Revisar cópia' });
    const start = async (prepare: boolean) => {
      await page
        .getByRole('button', { name: 'Iniciar transcrição local' })
        .click();
      await expect(choice).not.toBeChecked();
      if (prepare) await choice.check();
      await page
        .getByRole('button', { name: 'Iniciar transcrição', exact: true })
        .click();
      await expect(page.getByRole('log')).toContainText('Qual é o prazo');
    };
    const stop = page.getByRole('button', { name: 'Parar', exact: true });
    await start(false);
    await stop.click();
    await expect(page.getByText('Encerrada', { exact: true })).toBeVisible();
    await expect(review).toHaveCount(0);
    await start(true);
    await page
      .getByRole('button', { name: 'Desativar e apagar cópia' })
      .click();
    await expect(page.getByText('Cópia descartada.')).toBeVisible();
    await stop.click();
    await expect(review).toHaveCount(0);
    await start(true);
    await stop.click();
    await expect(review).toContainText('Qual é o prazo');
    await expect(
      review.getByRole('checkbox', { name: 'Sugestões' }),
    ).toBeDisabled();
    await review.getByRole('button', { name: 'Descartar cópia' }).click();
    await expect(review).toHaveCount(0);
    await expect(stat(destination)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(
      await app.evaluate(
        () => Reflect.get(globalThis, 'demoNetworkAttempts') as unknown,
      ),
    ).toBe(0);
  } finally {
    await app.close();
    await fixture.cleanup();
  }
});
