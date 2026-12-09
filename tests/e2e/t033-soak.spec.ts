import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { expect, test } from '@playwright/test';
import { createTestApp } from './testApp';

test('T033: continuous synthetic local session for 30 minutes', async () => {
  test.skip(process.env.T033_SOAK !== '1', 'Explicit 30-minute soak only');
  test.setTimeout(1_950_000);
  const fixture = await createTestApp({
    denyNetwork: true,
    denyCapture: true,
    syntheticNative: true,
  });
  const app = await fixture.launch();
  const rootPid = app.process().pid;
  if (!rootPid) throw new Error('Electron PID unavailable');
  const samples: {
    seconds: number;
    processes: number;
    rssKiB: number;
    segments: number;
  }[] = [];
  const observedPids = new Set<number>();
  const errors: string[] = [];
  let pauses = 0;
  let networkAttempts = -1;
  let captureAttempts = -1;
  let elapsedSeconds = 0;
  let closed = false;
  let remainingPids: number[];
  let failure: string | null = null;
  let started = performance.now();
  const sample = (segments: number) => {
    const rows = execFileSync('ps', ['-axo', 'pid=,ppid=,rss='], {
      encoding: 'utf8',
    })
      .trim()
      .split('\n')
      .map((line) => line.trim().split(/\s+/).map(Number));
    const descendants = new Set([rootPid]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const [pid, ppid] of rows) {
        if (pid && ppid && descendants.has(ppid) && !descendants.has(pid)) {
          descendants.add(pid);
          changed = true;
        }
      }
    }
    const matching = rows.filter(([pid]) => pid && descendants.has(pid));
    expect(matching.some(([pid]) => pid === rootPid)).toBe(true);
    for (const [pid] of matching) if (pid) observedPids.add(pid);
    samples.push({
      seconds: Math.round((performance.now() - started) / 1000),
      processes: matching.length,
      rssKiB: matching.reduce((sum, row) => sum + (row[2] ?? 0), 0),
      segments,
    });
  };
  try {
    app.on('close', () => {
      closed = true;
    });
    const page = await app.firstWindow();
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.name}`));
    page.on('crash', () => errors.push('renderer crash'));
    await page
      .getByRole('button', { name: 'Iniciar transcrição local' })
      .click();
    await page
      .getByRole('button', { name: 'Iniciar transcrição', exact: true })
      .click();
    const read = () =>
      page.evaluate(() =>
        window.meetingCopilot.session({ version: 15, action: 'read' }),
      );
    const preview = page.getByRole('region', { name: 'Transcrição ao vivo' });
    await expect(
      preview.getByText('Fala sintética do sistema.').first(),
    ).toBeVisible();
    const initial = await read();
    if (!initial.ok || !initial.local)
      throw new Error('Missing synthetic session');
    const sessionId = initial.local.config.sessionId;
    let previousId = initial.local.segments.at(-1)?.segmentId;
    started = performance.now();
    sample(initial.local.segments.length);
    let nextPause = started + 300_000;
    while (performance.now() - started < 1_800_000) {
      await page.waitForTimeout(30_000);
      const current = await read();
      if (!current.ok || !current.local)
        throw new Error('Synthetic session disappeared');
      expect(current).toMatchObject({
        session: {
          phase: 'running',
          mode: 'apple-local',
          consent: { context: false, remoteAudio: false },
        },
        local: { failed: false, config: { sessionId } },
      });
      expect(current.local.segments.length).toBeLessThanOrEqual(12);
      expect(current.local.segments.at(-1)?.segmentId).not.toBe(previousId);
      previousId = current.local.segments.at(-1)?.segmentId;
      expect(closed).toBe(false);
      expect(errors).toEqual([]);
      sample(current.local.segments.length);
      if (
        performance.now() >= nextPause &&
        performance.now() - started < 1_790_000
      ) {
        await page.getByRole('button', { name: 'Pausar' }).click();
        const paused = await read();
        expect(paused).toMatchObject({ session: { phase: 'paused' } });
        await page.waitForTimeout(3200);
        expect(await read()).toEqual(paused);
        await page.getByRole('button', { name: 'Retomar' }).click();
        await expect(
          preview.getByText('Sistema · pt-BR · Ouvindo'),
        ).toBeVisible();
        pauses += 1;
        nextPause += 300_000;
      }
    }
    elapsedSeconds = Math.floor((performance.now() - started) / 1000);
    expect(elapsedSeconds).toBeGreaterThanOrEqual(1800);
    await page.getByRole('button', { name: 'Parar' }).click();
    const stopped = await read();
    expect(stopped).toMatchObject({
      session: { phase: 'stopped' },
      local: null,
    });
    await page.waitForTimeout(3200);
    expect(await read()).toEqual(stopped);
    const attempts = await app.evaluate(() => {
      const state = globalThis as typeof globalThis & {
        demoNetworkAttempts: number;
        captureAttempts: number;
      };
      return {
        network: state.demoNetworkAttempts,
        capture: state.captureAttempts,
      };
    });
    networkAttempts = attempts.network;
    captureAttempts = attempts.capture;
    expect(attempts).toEqual({ network: 0, capture: 0 });
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    if (elapsedSeconds === 0)
      elapsedSeconds = Math.floor((performance.now() - started) / 1000);
    await app.close();
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const live = execFileSync('ps', ['-axo', 'pid='], { encoding: 'utf8' })
      .trim()
      .split(/\s+/)
      .map(Number);
    remainingPids = [...observedPids].filter((pid) => live.includes(pid));
    await fixture.cleanup();
    await writeFile(
      'docs/evidence/tasks/T033-soak.json',
      JSON.stringify(
        {
          elapsedSeconds,
          pauses,
          samples,
          networkAttempts,
          captureAttempts,
          errors,
          remainingPids,
          failure,
        },
        null,
        2,
      ) + '\n',
    );
  }
  expect(remainingPids).toEqual([]);
});

test('synthetic helper guard blocks other subprocesses without launching them', async () => {
  const fixture = await createTestApp({
    denyNetwork: true,
    denyCapture: true,
    syntheticNative: true,
  });
  const app = await fixture.launch();
  try {
    const result = await app.evaluate(() => {
      const child = process.getBuiltinModule('node:child_process');
      let blocked = false;
      try {
        child.spawn('/not-the-synthetic-helper');
      } catch {
        blocked = true;
      }
      return {
        blocked,
        attempts: (
          globalThis as typeof globalThis & { captureAttempts: number }
        ).captureAttempts,
      };
    });
    expect(result).toEqual({ blocked: true, attempts: 1 });
  } finally {
    await app.close();
    await fixture.cleanup();
  }
});

test('synthetic helper exits on stop while Electron stays open', async () => {
  const fixture = await createTestApp({
    denyNetwork: true,
    denyCapture: true,
    syntheticNative: true,
  });
  const app = await fixture.launch();
  try {
    const page = await app.firstWindow();
    await page
      .getByRole('button', { name: 'Iniciar transcrição local' })
      .click();
    await page
      .getByRole('button', { name: 'Iniciar transcrição', exact: true })
      .click();
    await expect(
      page.getByText('Fala sintética do sistema.').first(),
    ).toBeVisible();
    const rootPid = app.process().pid;
    const rows = execFileSync('ps', ['-axo', 'pid=,ppid=,command='], {
      encoding: 'utf8',
    })
      .trim()
      .split('\n');
    const helper = rows
      .map((line) => line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/))
      .find(
        (row) =>
          row &&
          Number(row[2]) === rootPid &&
          row[3]?.includes(
            '/MeetingCopilotTranscriber.app/Contents/MacOS/MeetingCopilotTranscriber',
          ),
      );
    expect(helper).toBeDefined();
    const helperPid = Number(helper?.[1]);
    await page.getByRole('button', { name: 'Parar' }).click();
    await expect
      .poll(() =>
        execFileSync('ps', ['-axo', 'pid='], { encoding: 'utf8' })
          .trim()
          .split(/\s+/)
          .map(Number),
      )
      .not.toContain(helperPid);
    expect(app.process().exitCode).toBeNull();
  } finally {
    await app.close();
    await fixture.cleanup();
  }
});
