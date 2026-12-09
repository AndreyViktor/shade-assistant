import { expect, test } from '@playwright/test';
import { createTestApp } from './testApp';

test('synthetic native callbacks reach the real app only during visual consent', async () => {
  test.skip(process.platform !== 'darwin', 'Apple Local requires macOS');
  const fixture = await createTestApp({
    syntheticNative: 'silent',
    syntheticHotkey: true,
  });
  const app = await fixture.launch();
  try {
    const page = await app.firstWindow();
    const mainState = () =>
      app.evaluate(({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows()[0];
        const state = globalThis as typeof globalThis & {
          syntheticHotkeyPid: number;
          syntheticCaptureCount: number;
          demoNetworkAttempts: number;
        };
        return {
          pid: state.syntheticHotkeyPid,
          captures: state.syntheticCaptureCount,
          network: state.demoNetworkAttempts,
          visible: window?.isVisible(),
          focused: window?.isFocused(),
        };
      });
    const press = async () => {
      const { pid } = await mainState();
      expect(pid).toBeGreaterThan(0);
      process.kill(pid, 'SIGUSR1');
    };
    await expect.poll(async () => (await mainState()).pid).toBeGreaterThan(0);
    await press();
    await page
      .getByRole('button', { name: 'Iniciar transcrição local' })
      .click();
    await page
      .getByRole('checkbox', { name: /Autorizar análise visual por atalho/ })
      .check();
    await page
      .getByRole('button', { name: 'Iniciar transcrição', exact: true })
      .click();
    await expect(
      page.getByRole('button', { name: 'Revogar autorização visual' }),
    ).toBeVisible();
    expect((await mainState()).captures).toBe(0);
    const before = await mainState();
    await press();
    await expect.poll(async () => (await mainState()).captures).toBe(1);
    const after = await mainState();
    expect(after.visible).toBe(before.visible);
    expect(after.focused).toBe(before.focused);
    await page
      .getByRole('button', { name: 'Revogar autorização visual' })
      .click();
    await press();
    await page.getByRole('button', { name: 'Parar' }).click();
    expect((await mainState()).captures).toBe(1);
    expect((await mainState()).network).toBe(0);
  } finally {
    await app.close();
    await fixture.cleanup();
  }
});

test('real Electron entry registers the signed native helper offline', async () => {
  test.skip(process.platform !== 'darwin', 'Carbon requires macOS');
  const { resolve } = await import('node:path');
  const fixture = await createTestApp({
    syntheticNative: 'silent',
    nativeHotkeyHelper: resolve(
      'native/macos/.build/MeetingCopilotTranscriber.app/Contents/MacOS/MeetingCopilotTranscriber',
    ),
  });
  const app = await fixture.launch();
  try {
    const page = await app.firstWindow();
    const result = await page.evaluate(() =>
      window.meetingCopilot.shortcuts('read'),
    );
    expect(result).toMatchObject({ ok: true, registered: true });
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
