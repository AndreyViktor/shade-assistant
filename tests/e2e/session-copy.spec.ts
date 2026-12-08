import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createTestApp } from './testApp';

test('archives one private evaluation file with the request, cards and feedback', async () => {
  test.skip(process.platform !== 'darwin', 'Apple Local requires macOS');
  const fixture = await createTestApp({
    syntheticNative: 'copy',
    syntheticSuggestions: true,
  });
  const app = await fixture.launch();
  try {
    const page = await app.firstWindow();
    await page
      .getByRole('button', { name: 'Iniciar transcrição local' })
      .click();
    await page
      .getByRole('checkbox', { name: /Adicionar sugestões de IA/ })
      .check();
    const choice = page.getByRole('checkbox', {
      name: /Salvar um arquivo para avaliar sugestões/,
    });
    await expect(choice).not.toBeChecked();
    await choice.check();
    await page.getByLabel('Limite de pedidos de sugestão').fill('1');
    await page.getByRole('button', { name: 'Iniciar com sugestões' }).click();
    const cards = page.getByRole('region', { name: 'Sugestões da reunião' });
    await cards
      .getByRole('button', { name: 'Útil: Sugestão sintética 01' })
      .click();
    await cards
      .getByLabel('Comentário local (opcional)')
      .fill('Voto sintético.');
    await cards.getByRole('button', { name: 'Salvar comentário' }).click();
    await page.getByRole('button', { name: 'Parar' }).click();
    await expect(page.getByText(/Arquivo de avaliação salvo/)).toBeVisible();
    const snapshot = await page.evaluate(() =>
      window.meetingCopilot.session({ version: 15, action: 'read' }),
    );
    if (!snapshot.ok || snapshot.copy?.phase !== 'review')
      throw new Error('Missing evaluation copy');
    expect(snapshot.copy).not.toHaveProperty('attempts');
    const directory = join(fixture.directory, 'conversas', snapshot.copy.id);
    expect(await readdir(directory)).toEqual(['sessao.json']);
    const file = join(directory, 'sessao.json');
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    const archived: unknown = JSON.parse(await readFile(file, 'utf8'));
    expect(archived).toMatchObject({
      schema: 'meeting-copilot.session-evaluation.v1',
      sessionId: snapshot.copy.id,
      transcript: expect.arrayContaining([
        expect.objectContaining({ source: 'system' }),
      ]),
      attempts: [
        {
          result: 'success',
          requestBody: await app.evaluate(() => {
            const requests: unknown = Reflect.get(
              globalThis,
              'syntheticSuggestionRequests',
            );
            if (!Array.isArray(requests) || requests.length !== 1)
              throw new Error('Expected one synthetic dispatch');
            return JSON.stringify(requests[0] as unknown);
          }),
          promptVersion: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
          response: {
            suggestions: expect.arrayContaining([
              expect.objectContaining({ cardId: 'suggestion-1' }),
            ]),
          },
        },
      ],
      cards: expect.arrayContaining([
        expect.objectContaining({
          id: 'suggestion-1',
          content: expect.objectContaining({ title: 'Sugestão sintética 01' }),
        }),
      ]),
      feedback: [
        {
          suggestionId: 'suggestion-1',
          value: 'useful',
          comment: 'Voto sintético.',
        },
      ],
    });
    expect(JSON.stringify(archived)).not.toContain('t024-synthetic-not-a-key');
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
    const copyChoice = page.getByRole('checkbox', {
      name: /Salvar transcrição e cartões/,
    });
    await expect(copyChoice).toBeChecked();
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
        window.meetingCopilot.session({ version: 15, action: 'read' }),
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
    const snapshot = await read();
    if (!snapshot.ok || snapshot.copy?.phase !== 'review')
      throw new Error('Missing review');
    const archive = join(fixture.directory, 'conversas', snapshot.copy.id);
    await expect(
      review.getByText(/Transcrição e cartões salvos/),
    ).toBeVisible();
    const transcriptFile = await readFile(
      join(archive, 'transcricao.json'),
      'utf8',
    );
    const cardsFile = await readFile(join(archive, 'cartoes.json'), 'utf8');
    expect(transcriptFile).toContain('Registro sintético 13.');
    expect(transcriptFile).not.toContain('Sugestão sintética');
    expect(cardsFile).toContain('Sugestão sintética 02');
    expect(cardsFile).not.toContain('Registro sintético 13.');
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
    await expect(page.getByText('Arquivo salvo em Markdown.')).toBeVisible();
    expect(await readFile(destination, 'utf8')).toBe(expected);
    expect((await stat(destination)).mode & 0o777).toBe(0o600);
    await expect(review).toHaveCount(0);
    expect(await read()).not.toHaveProperty('copy');
    await start.click();
    await expect(copyChoice).toBeChecked();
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

for (const [format, extension] of [
  ['Markdown', 'md'],
  ['Texto', 'txt'],
  ['JSON', 'json'],
] as const) {
  test(`saves the reviewed question and selected evidence as ${format} after cancellation, offline`, async () => {
    test.skip(process.platform !== 'darwin', 'Apple Local requires macOS');
    const fixture = await createTestApp({
      syntheticNative: 'suggestions',
      syntheticSuggestions: true,
    });
    const destination = join(fixture.directory, `perguntas.${extension}`);
    const app = await fixture.launch();
    try {
      await app.evaluate(({ dialog }, filePath) => {
        let cancel = true;
        dialog.showSaveDialog = () => {
          if (!cancel) return Promise.resolve({ canceled: false, filePath });
          cancel = false;
          return Promise.resolve({ canceled: true, filePath: '' });
        };
      }, destination);
      const page = await app.firstWindow();
      await page
        .getByRole('button', { name: 'Iniciar transcrição local' })
        .click();
      await page
        .getByRole('checkbox', { name: /Salvar transcrição e cartões/ })
        .check();
      await page
        .getByRole('checkbox', { name: /Adicionar sugestões de IA/ })
        .check();
      await page.getByLabel('Limite de pedidos de sugestão').fill('1');
      await page.getByRole('button', { name: 'Iniciar com sugestões' }).click();

      const original = 'Qual é o prazo do projeto Aurora?';
      const speech = 'Qual é o prazo do projeto fictício Aurora?';
      const correction = 'Qual data vamos confirmar com a equipe de Aurora?';
      const result = page.getByRole('article', { name: original });
      await result.getByRole('button', { name: 'Corrigir' }).click();
      await result.getByLabel('Correção do resultado').fill(correction);
      await result.getByRole('button', { name: 'Aplicar correção' }).click();
      await expect(
        page.getByRole('article', { name: correction }),
      ).toContainText('Corrigido por você');
      const requests = () =>
        app.evaluate(
          () =>
            (
              globalThis as typeof globalThis & {
                syntheticSuggestionRequests: unknown[];
              }
            ).syntheticSuggestionRequests,
        );
      const sentBeforeExport = await requests();
      expect(sentBeforeExport).toHaveLength(1);
      await page.getByRole('button', { name: 'Parar' }).click();

      const review = page.getByRole('region', { name: 'Revisar cópia' });
      await review.getByRole('radio', { name: format, exact: true }).check();
      const preview = review.getByRole('region', {
        name: `Prévia do ${format}`,
      });
      await review.getByRole('checkbox', { name: 'Conversa' }).uncheck();
      await review.getByRole('checkbox', { name: 'Sugestões' }).uncheck();
      const evidence = review.getByRole('checkbox', { name: 'Evidências' });
      await evidence.uncheck();
      await expect(preview).toContainText(correction);
      await expect(preview).not.toContainText(speech);
      await expect(preview).not.toContainText('Prazo sintético Aurora');
      await evidence.check();
      await expect(preview).toContainText(speech);
      const expected = await preview.textContent();
      expect(expected).toContain(original);
      if (format === 'JSON') {
        const parsed: unknown = JSON.parse(expected ?? '');
        expect(parsed).toMatchObject({
          questions: [
            {
              text: correction,
              originalText: original,
              reviewStatus: 'corrected',
            },
          ],
          evidence: [
            {
              section: 'questions',
              speech: [
                { source: 'mic', startMs: 0, endMs: 1000, text: speech },
              ],
            },
          ],
        });
        expect(parsed).not.toHaveProperty('transcript');
        expect(parsed).not.toHaveProperty('suggestions');
      }
      const save = review.getByRole('button', { name: `Salvar ${format}` });
      await save.click();
      await expect(page.getByText(/Salvamento cancelado/)).toBeVisible();
      await expect(stat(destination)).rejects.toMatchObject({ code: 'ENOENT' });
      expect(await preview.textContent()).toBe(expected);
      await save.click();
      await expect(page.getByText(`Arquivo salvo em ${format}.`)).toBeVisible();
      expect(await readFile(destination, 'utf8')).toBe(expected);
      expect((await stat(destination)).mode & 0o777).toBe(0o600);
      await expect(review).toHaveCount(0);
      expect(await requests()).toEqual(sentBeforeExport);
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
}

test('opting out and disabling before stop leave no archive; review dismissal preserves the archive', async () => {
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
    const choice = page.getByRole('checkbox', {
      name: /Salvar transcrição e cartões/,
    });
    const review = page.getByRole('region', { name: 'Revisar cópia' });
    const start = async (prepare: boolean) => {
      await page
        .getByRole('button', { name: 'Iniciar transcrição local' })
        .click();
      await expect(choice).toBeChecked();
      if (!prepare) await choice.uncheck();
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
    await expect(
      stat(join(fixture.directory, 'conversas')),
    ).rejects.toMatchObject({ code: 'ENOENT' });
    await start(true);
    await page
      .getByRole('button', { name: 'Desativar e apagar cópia' })
      .click();
    await expect(page.getByText('Cópia descartada.')).toBeVisible();
    await stop.click();
    await expect(review).toHaveCount(0);
    await expect(
      stat(join(fixture.directory, 'conversas')),
    ).rejects.toMatchObject({ code: 'ENOENT' });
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
