import { hasExactKeys } from '../validation';

export const VISUAL_CHANNEL = 'meeting-copilot:visual-review';
export const VISUAL_INVALIDATED = 'meeting-copilot:visual-invalidated';
export type VisualRequest =
  | { version: 1; action: 'list' | 'cancel' }
  | { version: 1; action: 'capture'; token: string };
export type VisualResult =
  | {
      version: 1;
      ok: true;
      kind: 'windows';
      windows: { token: string; label: string }[];
    }
  | {
      version: 1;
      ok: true;
      kind: 'image';
      width: number;
      height: number;
      pixels: Uint8Array;
    }
  | { version: 1; ok: true; kind: 'cancelled' }
  | {
      version: 1;
      ok: false;
      code:
        | 'INVALID_REQUEST'
        | 'FORBIDDEN'
        | 'UNAVAILABLE'
        | 'CAPTURE_PERMISSION_REQUIRED';
    };

export function parseVisualRequest(value: unknown): VisualRequest | null {
  if (
    hasExactKeys(value, ['version', 'action']) &&
    value.version === 1 &&
    (value.action === 'list' || value.action === 'cancel')
  )
    return { version: 1, action: value.action };
  if (
    hasExactKeys(value, ['version', 'action', 'token']) &&
    value.version === 1 &&
    value.action === 'capture' &&
    typeof value.token === 'string' &&
    /^[0-9a-f-]{36}$/.test(value.token)
  )
    return { version: 1, action: 'capture', token: value.token };
  return null;
}

export function parseVisualResult(value: unknown): VisualResult {
  if (
    hasExactKeys(value, ['version', 'ok', 'kind']) &&
    value.version === 1 &&
    value.ok === true &&
    value.kind === 'cancelled'
  )
    return { version: 1, ok: true, kind: 'cancelled' };
  if (
    hasExactKeys(value, ['version', 'ok', 'kind', 'windows']) &&
    value.version === 1 &&
    value.ok === true &&
    value.kind === 'windows' &&
    Array.isArray(value.windows) &&
    value.windows.length <= 100 &&
    value.windows.every(
      (w: unknown) =>
        hasExactKeys(w, ['token', 'label']) &&
        typeof w.token === 'string' &&
        /^[0-9a-f-]{36}$/.test(w.token) &&
        typeof w.label === 'string' &&
        w.label.length > 0 &&
        w.label.length <= 400,
    )
  )
    return {
      version: 1,
      ok: true,
      kind: 'windows',
      windows: value.windows as { token: string; label: string }[],
    };
  if (
    hasExactKeys(value, [
      'version',
      'ok',
      'kind',
      'width',
      'height',
      'pixels',
    ]) &&
    value.version === 1 &&
    value.ok === true &&
    value.kind === 'image' &&
    Number.isSafeInteger(value.width) &&
    Number.isSafeInteger(value.height) &&
    (value.width as number) > 0 &&
    (value.height as number) > 0 &&
    (value.width as number) <= 8192 &&
    (value.height as number) <= 8192 &&
    (value.width as number) * (value.height as number) <= 32_000_000 &&
    value.pixels instanceof Uint8Array &&
    value.pixels.length ===
      (value.width as number) * (value.height as number) * 4
  )
    return value as VisualResult;
  if (
    hasExactKeys(value, ['version', 'ok', 'code']) &&
    value.version === 1 &&
    value.ok === false &&
    [
      'INVALID_REQUEST',
      'FORBIDDEN',
      'UNAVAILABLE',
      'CAPTURE_PERMISSION_REQUIRED',
    ].includes(value.code as string)
  )
    return value as VisualResult;
  return { version: 1, ok: false, code: 'UNAVAILABLE' };
}
