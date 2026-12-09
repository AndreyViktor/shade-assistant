import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname } from 'node:path';

/** One bounded, private helper process owns the Carbon registration. */
export function createNativeCaptureShortcut(
  resolveExecutable: () => Promise<string>,
) {
  let child: ChildProcessWithoutNullStreams | undefined;
  let generation = 0;
  async function clear() {
    generation++;
    const old = child;
    child = undefined;
    if (!old) return;
    old.stdin.end();
    if (old.exitCode !== null || old.signalCode !== null) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        old.kill('SIGKILL');
        resolve();
      }, 1000);
      old.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
  async function register(
    accelerator: string,
    callback: () => void,
  ): Promise<boolean> {
    const match = /^CommandOrControl\+Alt\+Shift\+F([1-9]|1[0-2])$/.exec(
      accelerator,
    );
    if (!match) return false;
    await clear();
    const current = generation;
    let executable: string;
    try {
      executable = await resolveExecutable();
    } catch {
      return false;
    }
    if (current !== generation) return false;
    return new Promise<boolean>((resolve) => {
      const processChild = spawn(
        executable,
        ['--capture-hotkey', String(process.pid), match[1] ?? ''],
        {
          cwd: dirname(executable),
          env: {
            HOME: homedir(),
            LANG: process.env['LANG'] ?? 'en_US.UTF-8',
            PATH: '/usr/bin:/bin',
            TMPDIR: process.env['TMPDIR'] ?? '/tmp',
          },
          stdio: ['pipe', 'pipe', 'pipe'],
        },
      );
      child = processChild;
      let ready = false;
      let settled = false;
      let pending = '';
      const finish = (value: boolean) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(value);
        }
      };
      const fail = () => {
        if (child === processChild) child = undefined;
        processChild.kill();
        finish(false);
      };
      const timer = setTimeout(fail, 5000);
      processChild.stderr.resume();
      processChild.stdin.on('error', () => undefined);
      processChild.on('error', fail);
      processChild.on('exit', () => {
        if (child === processChild) child = undefined;
        finish(false);
      });
      processChild.stdout.on('data', (data: Buffer) => {
        if (current !== generation || child !== processChild) return;
        pending += data.toString('ascii');
        if (pending.length > 64) return fail();
        let end: number;
        while ((end = pending.indexOf('\n')) >= 0) {
          const line = pending.slice(0, end);
          pending = pending.slice(end + 1);
          if (!ready && line === 'ready') {
            ready = true;
            finish(true);
          } else if (ready && line === 'press') callback();
          else return fail();
        }
      });
    });
  }
  return {
    register,
    clear,
    isActive: () =>
      child !== undefined &&
      child.exitCode === null &&
      child.signalCode === null,
  };
}
