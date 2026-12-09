import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { DiagnosticReport } from '../../contracts/ipc/diagnostics';
import type { ReadinessService } from '../readiness/createReadinessService';
import type { SettingsService } from '../settings/createSettingsService';

const execute = promisify(execFile);
const unavailable = 'unavailable' as const;
const emptyFuses = (): DiagnosticReport['fuses'] => ({
  runAsNode: unavailable,
  nodeOptions: unavailable,
  inspector: unavailable,
  asarIntegrity: unavailable,
  onlyAsar: unavailable,
});
export function parseFuses(bytes: Buffer): DiagnosticReport['fuses'] {
  const marker = Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX');
  const positions: number[] = [];
  for (
    let i = bytes.indexOf(marker);
    i !== -1;
    i = bytes.indexOf(marker, i + marker.length)
  )
    positions.push(i + marker.length);
  const wires = positions.flatMap((i) => {
    const size = bytes[i + 1];
    if (
      bytes[i] !== 1 ||
      size === undefined ||
      size < 6 ||
      size > 32 ||
      i + 2 + size > bytes.length
    )
      return [];
    const wire = bytes.subarray(i + 2, i + 2 + size).toString('ascii');
    return /^[01r]+$/.test(wire) ? [wire] : [];
  });
  if (wires.length === 0 || !wires.every((wire) => wire === wires[0]))
    return emptyFuses();
  const wire = wires[0] ?? '';
  const state = (i: number) =>
    wire[i] === '1'
      ? ('enabled' as const)
      : wire[i] === '0'
        ? ('disabled' as const)
        : wire[i] === 'r'
          ? ('removed' as const)
          : unavailable;
  return {
    runAsNode: state(0),
    nodeOptions: state(2),
    inspector: state(3),
    asarIntegrity: state(4),
    onlyAsar: state(5),
  };
}
export async function createDiagnosticReport(options: {
  appVersion: string;
  electronVersion: string;
  osVersion: string;
  executable: string;
  platform: NodeJS.Platform;
  readiness: ReadinessService;
  settings: SettingsService;
  lifecycle: DiagnosticReport['lifecycle'];
}): Promise<DiagnosticReport> {
  const [readiness, preferences, fuses, signature] = await Promise.all([
    options.readiness.check(),
    options.settings.getDiagnosticPreferences().catch(() => null),
    (async () => {
      try {
        const path =
          options.platform === 'darwin'
            ? resolve(
                dirname(options.executable),
                '../Frameworks/Electron Framework.framework/Versions/A/Electron Framework',
              )
            : options.executable;
        return parseFuses(await readFile(path));
      } catch {
        return emptyFuses();
      }
    })(),
    (async () => {
      if (options.platform !== 'darwin')
        return 'invalid-or-unavailable' as const;
      try {
        await execute(
          '/usr/bin/codesign',
          ['--verify', '--strict', options.executable],
          { timeout: 5000, maxBuffer: 16384 },
        );
        return 'valid' as const;
      } catch {
        return 'invalid-or-unavailable' as const;
      }
    })(),
  ]);
  const safeVersion = (v: string) => (/^[0-9.]{1,32}$/.test(v) ? v : '0');
  return {
    version: 1,
    versions: {
      app: safeVersion(options.appVersion),
      electron: safeVersion(options.electronVersion),
      os: safeVersion(options.osVersion),
    },
    permissions: {
      microphone: readiness.microphone.state,
      systemAudio: readiness.systemAudio.state,
      speechRecognition: readiness.speechRecognition.state,
      helper: readiness.helper.state,
    },
    preferences,
    lifecycle: options.lifecycle,
    signature: {
      app: signature,
      helper: readiness.helperIdentity?.signature ?? unavailable,
    },
    fuses,
  };
}
