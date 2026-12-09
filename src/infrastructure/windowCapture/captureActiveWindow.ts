import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname } from 'node:path';

const MAX_IMAGE_BYTES = 64_000_000;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export type WindowCaptureFailure =
  | 'aborted'
  | 'unavailable'
  | 'permission-required'
  | 'window-unavailable'
  | 'image-too-large'
  | 'capture-failed';

export class WindowCaptureError extends Error {
  constructor(readonly code: WindowCaptureFailure) {
    super(`Window capture failed: ${code}`);
  }
}

/** Local transport only. The caller must check session and gesture before invoking. */
export async function captureActiveWindow(
  resolveExecutable: () => Promise<string>,
  signal: AbortSignal,
): Promise<Buffer> {
  if (signal.aborted) throw new WindowCaptureError('aborted');
  let executable: string;
  try {
    executable = await resolveExecutable();
  } catch {
    throw new WindowCaptureError(signal.aborted ? 'aborted' : 'unavailable');
  }
  if (signal.aborted) throw new WindowCaptureError('aborted');
  const output = await new Promise<Buffer>((resolve, reject) => {
    execFile(
      executable,
      ['--capture-active-window', String(process.pid)],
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
        maxBuffer: MAX_IMAGE_BYTES,
        windowsHide: true,
        signal,
      },
      (error, stdout) => {
        if (signal.aborted) {
          stdout.fill(0);
          return reject(new WindowCaptureError('aborted'));
        }
        if (error) {
          stdout.fill(0);
          const code = typeof error.code === 'number' ? error.code : null;
          return reject(
            new WindowCaptureError(
              code === 77
                ? 'permission-required'
                : code === 69
                  ? 'window-unavailable'
                  : code === 75
                    ? 'image-too-large'
                    : 'capture-failed',
            ),
          );
        }
        resolve(stdout);
      },
    );
  });
  if (signal.aborted) {
    output.fill(0);
    throw new WindowCaptureError('aborted');
  }
  if (!isBoundedPng(output)) {
    output.fill(0);
    throw new WindowCaptureError('capture-failed');
  }
  return output;
}

/** Validate the wire envelope and dimensions before handing bytes to a decoder. */
export function isBoundedPng(data: Buffer): boolean {
  if (
    data.length < 45 ||
    data.length > MAX_IMAGE_BYTES ||
    !data.subarray(0, 8).equals(PNG_SIGNATURE) ||
    data.readUInt32BE(8) !== 13 ||
    data.toString('ascii', 12, 16) !== 'IHDR'
  )
    return false;
  const width = data.readUInt32BE(16);
  const height = data.readUInt32BE(20);
  if (
    !width ||
    !height ||
    width > 8192 ||
    height > 8192 ||
    width * height > 32_000_000
  )
    return false;
  let offset = 8;
  let sawData = false;
  while (offset + 12 <= data.length) {
    const length = data.readUInt32BE(offset);
    const end = offset + 12 + length;
    if (end > data.length) return false;
    const type = data.toString('ascii', offset + 4, offset + 8);
    if (type === 'IDAT') sawData = true;
    if (type === 'IEND') return length === 0 && sawData && end === data.length;
    offset = end;
  }
  return false;
}
