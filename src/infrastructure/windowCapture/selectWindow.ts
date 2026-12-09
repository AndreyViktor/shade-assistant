import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import { isBoundedPng, WindowCaptureError } from './captureActiveWindow';

export type SelectableWindow = { id: number; owner: number; label: string };

async function invoke(
  resolveExecutable: () => Promise<string>,
  args: string[],
  signal: AbortSignal,
  maxBuffer: number,
): Promise<Buffer> {
  if (signal.aborted) throw new WindowCaptureError('aborted');
  let executable: string;
  try {
    executable = await resolveExecutable();
  } catch {
    throw new WindowCaptureError('unavailable');
  }
  if (signal.aborted) throw new WindowCaptureError('aborted');
  return new Promise((resolve, reject) => {
    execFile(
      executable,
      args,
      {
        cwd: dirname(executable),
        env: {
          HOME: homedir(),
          LANG: process.env['LANG'] ?? 'en_US.UTF-8',
          PATH: '/usr/bin:/bin',
          TMPDIR: process.env['TMPDIR'] ?? '/tmp',
        },
        encoding: 'buffer',
        timeout: 15_000,
        maxBuffer,
        windowsHide: true,
        signal,
      },
      (error, stdout) => {
        if (signal.aborted) {
          stdout.fill(0);
          reject(new WindowCaptureError('aborted'));
          return;
        }
        if (error) {
          stdout.fill(0);
          reject(
            new WindowCaptureError(
              error.code === 77
                ? 'permission-required'
                : error.code === 69
                  ? 'window-unavailable'
                  : error.code === 75
                    ? 'image-too-large'
                    : 'capture-failed',
            ),
          );
          return;
        }
        resolve(stdout);
      },
    );
  });
}

export async function listWindows(
  resolveExecutable: () => Promise<string>,
  signal: AbortSignal,
): Promise<SelectableWindow[]> {
  const bytes = await invoke(
    resolveExecutable,
    ['--list-windows', String(process.pid)],
    signal,
    100_000,
  );
  try {
    const result: unknown = JSON.parse(bytes.toString('utf8'));
    if (
      !Array.isArray(result) ||
      result.length > 100 ||
      !result.every(isSelectableWindow)
    )
      throw new Error();
    return result;
  } catch {
    throw new WindowCaptureError('capture-failed');
  } finally {
    bytes.fill(0);
  }
}

export async function captureSelectedWindow(
  resolveExecutable: () => Promise<string>,
  target: SelectableWindow,
  signal: AbortSignal,
): Promise<Buffer> {
  if (!isSelectableWindow(target))
    throw new WindowCaptureError('window-unavailable');
  const bytes = await invoke(
    resolveExecutable,
    [
      '--capture-window',
      String(process.pid),
      String(target.owner),
      String(target.id),
    ],
    signal,
    64_000_000,
  );
  if (!isBoundedPng(bytes)) {
    bytes.fill(0);
    throw new WindowCaptureError('capture-failed');
  }
  return bytes;
}

function isSelectableWindow(value: unknown): value is SelectableWindow {
  if (
    typeof value !== 'object' ||
    value === null ||
    Object.keys(value).sort().join(',') !== 'id,label,owner'
  )
    return false;
  const candidate = value as Record<string, unknown>;
  return (
    Number.isSafeInteger(candidate.id) &&
    (candidate.id as number) > 0 &&
    (candidate.id as number) <= 0xffffffff &&
    Number.isSafeInteger(candidate.owner) &&
    (candidate.owner as number) > 0 &&
    (candidate.owner as number) <= 0x7fffffff &&
    typeof candidate.label === 'string' &&
    candidate.label.length > 0 &&
    candidate.label.length <= 400
  );
}
