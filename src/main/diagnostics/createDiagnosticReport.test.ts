// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { defaultPreferences } from '../../contracts/settings/preferences';
import { unavailableReadiness } from '../../contracts/ipc/readiness';
import { parseDiagnosticResult } from '../../contracts/ipc/diagnostics';
import { createDiagnosticReport, parseFuses } from './createDiagnosticReport';

const marker = Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX');
const wire = (value: string) =>
  Buffer.concat([marker, Buffer.from([1, value.length]), Buffer.from(value)]);
describe('private diagnostics', () => {
  it('reads fuse states and rejects malformed or contradictory wires', () => {
    expect(parseFuses(wire('101100011'))).toEqual({
      runAsNode: 'enabled',
      nodeOptions: 'enabled',
      inspector: 'enabled',
      asarIntegrity: 'disabled',
      onlyAsar: 'disabled',
    });
    expect(
      parseFuses(Buffer.concat([wire('101100011'), wire('001100011')]))
        .runAsNode,
    ).toBe('unavailable');
    expect(parseFuses(wire('abc123')).runAsNode).toBe('unavailable');
    expect(parseFuses(Buffer.from('')).runAsNode).toBe('unavailable');
  });
  it('selects only allowlisted state, never credential, helper identity or raw errors', async () => {
    const readiness = unavailableReadiness('helper-missing');
    const secret = 'fake-secret-and-transcript';
    const getApiKey = vi.fn().mockResolvedValue(secret);
    const report = await createDiagnosticReport({
      appVersion: '1.2.3',
      electronVersion: '45.4.1',
      osVersion: '25.6.0',
      executable: '/missing',
      platform: 'linux',
      lifecycle: {
        phase: 'stopped',
        mode: 'demo',
        lastError: 'TRANSCRIPTION_START_FAILED',
      },
      readiness: {
        check: () =>
          Promise.resolve({
            ...readiness,
            helperIdentity: {
              process: 'MeetingCopilotTranscriber',
              bundleIdentifier: secret,
              signingIdentifier: secret,
              signature: 'no-team',
            },
          }),
        openSettings: vi.fn(),
      },
      settings: {
        getApiKey,
        execute: vi.fn(),
        getDiagnosticPreferences: () =>
          Promise.resolve(defaultPreferences('darwin')),
      },
    });
    expect(JSON.stringify(report)).not.toContain(secret);
    expect(getApiKey).not.toHaveBeenCalled();
    expect(report.signature.helper).toBe('no-team');
    expect(
      parseDiagnosticResult({
        version: 1,
        ok: true,
        action: 'preview',
        report,
      }),
    ).toMatchObject({ ok: true });
    expect(
      parseDiagnosticResult({
        version: 1,
        ok: true,
        action: 'preview',
        report: { ...report, transcript: secret },
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_RESPONSE' });
    expect(
      parseDiagnosticResult({
        version: 1,
        ok: true,
        action: 'preview',
        report: {
          ...report,
          signature: { ...report.signature, helper: ['no-team'] },
        },
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_RESPONSE' });
    expect(
      parseDiagnosticResult({
        version: 1,
        ok: true,
        action: 'preview',
        report: {
          ...report,
          lifecycle: { ...report.lifecycle, lastError: secret },
        },
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_RESPONSE' });
  });
});
