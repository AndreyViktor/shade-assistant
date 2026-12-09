// @vitest-environment node
import { spawn, execFile } from 'node:child_process';
import type {
  ChildProcessWithoutNullStreams,
  SpawnOptions,
} from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { AppleNativeTranscriptionProvider } from '../../src/infrastructure/transcription/apple/AppleNativeTranscriptionProvider';
import type {
  AudioSource,
  TranscriptionEvent,
} from '../../src/contracts/native/protocol';

const enabled = process.env['T033_REAL_SOAK'] === '1';
const run = promisify(execFile);
const sources: AudioSource[] = ['mic', 'system'];
const phrase =
  'Precisamos revisar o plano de entrega amanhã antes da reunião da equipe.';
const terms = [
  'precisamos',
  'revisar',
  'plano',
  'entrega',
  'reuniao',
  'equipe',
];

it.skipIf(!enabled)(
  'measures a single local real capture session',
  async () => {
    const helper = process.env['MEETING_COPILOT_HELPER'];
    const reportPath = process.env['T033_REPORT'];
    if (!helper || !reportPath)
      throw new Error('Missing helper or report path');
    let pid = 0;
    let failed = false;
    let stopped = false;
    let eventCount = 0;
    const finals = { mic: 0, system: 0 };
    const matched = { mic: 0, system: 0 };
    const samples: Array<{
      elapsedSeconds: number;
      rssKiB: number;
      pid: number;
    }> = [];
    const pauses: Array<{ elapsedSeconds: number; eventsDuringPause: number }> =
      [];
    const provider = new AppleNativeTranscriptionProvider({
      resolveExecutable: () => Promise.resolve(helper),
      spawnProcess: (executable: string, options: SpawnOptions) => {
        const child = spawn(
          executable,
          [],
          options,
        ) as ChildProcessWithoutNullStreams;
        pid = child.pid ?? 0;
        return child;
      },
    });
    const onEvent = (event: TranscriptionEvent): void => {
      eventCount += 1;
      if (event.type !== 'final') return;
      finals[event.source] += 1;
      const normalized = event.text
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '')
        .toLowerCase();
      if (terms.filter((term) => normalized.includes(term)).length >= 3)
        matched[event.source] += 1;
    };
    const startedAt = new Date().toISOString();
    let elapsedSeconds = 0;
    let afterStopEvents = -1;
    let helperAliveAfterStop = true;
    let errorCode = '';
    try {
      await provider.start(
        { sessionId: `t033-${randomUUID()}`, sources, locale: 'pt-BR' },
        onEvent,
        new AbortController().signal,
        () => {
          failed = true;
        },
      );
      const start = performance.now();
      process.stdout.write('REAL_SOAK_STARTED\n');
      for (let tick = 0; tick <= 60; tick += 1) {
        const target = start + tick * 30_000;
        await delay(Math.max(0, target - performance.now()));
        elapsedSeconds = Math.round((performance.now() - start) / 1000);
        if (failed) throw new Error('Provider reported failure');
        const { stdout } = await run('/bin/ps', [
          '-o',
          'rss=',
          '-p',
          String(pid),
        ]);
        const rssKiB = Number(stdout.trim());
        if (!Number.isFinite(rssKiB) || rssKiB <= 0)
          throw new Error('Helper RSS unavailable');
        samples.push({ elapsedSeconds, rssKiB, pid });
        if (tick % 4 === 0 && tick < 60)
          await run('/usr/bin/say', ['-v', 'Luciana', phrase]);
        if ([10, 30, 50].includes(tick)) {
          await provider.pause();
          await delay(3_000);
          const before = eventCount;
          await run('/usr/bin/say', ['-v', 'Luciana', phrase]);
          await delay(3_000);
          pauses.push({
            elapsedSeconds,
            eventsDuringPause: eventCount - before,
          });
          await provider.resume();
          await run('/usr/bin/say', ['-v', 'Luciana', phrase]);
        }
        if (tick % 2 === 0)
          process.stdout.write(`REAL_SOAK_PROGRESS ${elapsedSeconds}s\n`);
      }
      await delay(12_000);
      elapsedSeconds = Math.round((performance.now() - start) / 1000);
      expect(elapsedSeconds).toBeGreaterThanOrEqual(1800);
      expect(failed).toBe(false);
      for (const source of sources) {
        expect(finals[source], `${source} final count`).toBeGreaterThan(0);
        expect(
          matched[source],
          `${source} synthetic phrase match count`,
        ).toBeGreaterThan(0);
      }
      expect(pauses).toHaveLength(3);
      expect(pauses.every((pause) => pause.eventsDuringPause === 0)).toBe(true);
      await provider.stop();
      stopped = true;
      const countAtStop = eventCount;
      await delay(3_000);
      afterStopEvents = eventCount - countAtStop;
      try {
        process.kill(pid, 0);
      } catch {
        helperAliveAfterStop = false;
      }
      expect(afterStopEvents).toBe(0);
      expect(helperAliveAfterStop).toBe(false);
    } catch (error) {
      errorCode = error instanceof Error ? error.name : 'UnknownError';
      throw error;
    } finally {
      if (!stopped) await provider.stop().catch(() => undefined);
      await writeFile(
        reportPath,
        JSON.stringify(
          {
            startedAt,
            elapsedSeconds,
            pid,
            finals,
            matched,
            samples,
            pauses,
            failed,
            stopped,
            afterStopEvents,
            helperAliveAfterStop,
            errorCode,
          },
          null,
          2,
        ) + '\n',
      );
    }
  },
  1_950_000,
);
