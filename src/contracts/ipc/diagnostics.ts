import { hasExactKeys } from '../validation';
import { parsePreferences, type Preferences } from '../settings/preferences';
import { PREFLIGHT_STATES, type PreflightState } from './readiness';
import { ERROR_CODES, type IpcErrorCode } from './appStatus';

export const DIAGNOSTICS_CHANNEL = 'meeting-copilot:diagnostics';
export type DiagnosticRequest = { version: 1; action: 'preview' | 'export' };
type FuseState = 'enabled' | 'disabled' | 'removed' | 'unavailable';
export type DiagnosticReport = {
  version: 1;
  versions: { app: string; electron: string; os: string };
  permissions: {
    microphone: PreflightState;
    systemAudio: PreflightState;
    speechRecognition: PreflightState;
    helper: PreflightState;
  };
  preferences: Preferences | null;
  lifecycle: {
    phase: 'idle' | 'running' | 'paused' | 'stopped';
    mode: 'demo' | 'apple-local' | 'openai-stt';
    lastError: IpcErrorCode | null;
  };
  signature: {
    app: 'valid' | 'invalid-or-unavailable';
    helper: 'no-team' | 'team-signed' | 'unavailable';
  };
  fuses: {
    runAsNode: FuseState;
    nodeOptions: FuseState;
    inspector: FuseState;
    asarIntegrity: FuseState;
    onlyAsar: FuseState;
  };
};
export type DiagnosticResult =
  | { version: 1; ok: true; action: 'preview'; report: DiagnosticReport }
  | { version: 1; ok: true; action: 'export'; saved: boolean }
  | {
      version: 1;
      ok: false;
      code:
        | 'INVALID_REQUEST'
        | 'FORBIDDEN'
        | 'UNAVAILABLE'
        | 'INVALID_RESPONSE'
        | 'TIMEOUT';
    };
export function parseDiagnosticRequest(
  value: unknown,
): DiagnosticRequest | null {
  return hasExactKeys(value, ['version', 'action']) &&
    value.version === 1 &&
    (value.action === 'preview' || value.action === 'export')
    ? { version: 1, action: value.action }
    : null;
}
const failures = [
  'INVALID_REQUEST',
  'FORBIDDEN',
  'UNAVAILABLE',
  'INVALID_RESPONSE',
  'TIMEOUT',
] as const;
export function diagnosticFailure(
  code: (typeof failures)[number],
): DiagnosticResult {
  return { version: 1, ok: false, code };
}
export function parseDiagnosticResult(value: unknown): DiagnosticResult {
  if (
    hasExactKeys(value, ['version', 'ok', 'action', 'report']) &&
    value.version === 1 &&
    value.ok === true &&
    value.action === 'preview'
  ) {
    const report = parseReport(value.report);
    if (report) return { version: 1, ok: true, action: 'preview', report };
  }
  if (
    hasExactKeys(value, ['version', 'ok', 'action', 'saved']) &&
    value.version === 1 &&
    value.ok === true &&
    value.action === 'export' &&
    typeof value.saved === 'boolean'
  )
    return { version: 1, ok: true, action: 'export', saved: value.saved };
  if (
    hasExactKeys(value, ['version', 'ok', 'code']) &&
    value.version === 1 &&
    value.ok === false
  ) {
    const code = failures.find((v) => v === value.code);
    if (code) return diagnosticFailure(code);
  }
  return diagnosticFailure('INVALID_RESPONSE');
}
function parseReport(v: unknown): DiagnosticReport | null {
  if (
    !hasExactKeys(v, [
      'version',
      'versions',
      'permissions',
      'preferences',
      'lifecycle',
      'signature',
      'fuses',
    ]) ||
    v.version !== 1 ||
    !hasExactKeys(v.versions, ['app', 'electron', 'os']) ||
    !hasExactKeys(v.permissions, [
      'microphone',
      'systemAudio',
      'speechRecognition',
      'helper',
    ]) ||
    !hasExactKeys(v.lifecycle, ['phase', 'mode', 'lastError']) ||
    !hasExactKeys(v.signature, ['app', 'helper']) ||
    !hasExactKeys(v.fuses, [
      'runAsNode',
      'nodeOptions',
      'inspector',
      'asarIntegrity',
      'onlyAsar',
    ])
  )
    return null;
  const versions = v.versions,
    permissions = v.permissions,
    lifecycle = v.lifecycle,
    signature = v.signature,
    fuses = v.fuses;
  if (
    !Object.values(versions).every(
      (x) => typeof x === 'string' && /^[0-9.]{1,32}$/.test(x),
    ) ||
    !Object.values(permissions).every((x) =>
      PREFLIGHT_STATES.some((s) => s === x),
    ) ||
    !['idle', 'running', 'paused', 'stopped'].some(
      (x) => x === lifecycle.phase,
    ) ||
    !['demo', 'apple-local', 'openai-stt'].some((x) => x === lifecycle.mode) ||
    !(
      lifecycle.lastError === null ||
      ERROR_CODES.some((code) => code === lifecycle.lastError)
    ) ||
    !['valid', 'invalid-or-unavailable'].some((x) => x === signature.app) ||
    !['no-team', 'team-signed', 'unavailable'].some(
      (x) => x === signature.helper,
    ) ||
    !Object.values(fuses).every((x) =>
      ['enabled', 'disabled', 'removed', 'unavailable'].some((s) => s === x),
    )
  )
    return null;
  const preferences =
    v.preferences === null ? null : parsePreferences(v.preferences);
  if (v.preferences !== null && !preferences) return null;
  return {
    version: 1,
    versions: versions as DiagnosticReport['versions'],
    permissions: permissions as DiagnosticReport['permissions'],
    preferences,
    lifecycle: lifecycle as DiagnosticReport['lifecycle'],
    signature: signature as DiagnosticReport['signature'],
    fuses: fuses as DiagnosticReport['fuses'],
  };
}
