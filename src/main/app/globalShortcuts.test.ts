import { describe, expect, it, vi } from 'vitest';
import { createGlobalShortcuts } from './globalShortcuts';
import { DEFAULT_SHORTCUTS } from '../../contracts/shortcuts/configuration';

function setup() {
  const callbacks = new Map<string, () => void>();
  const register = vi.fn((key: string, callback: () => void) => {
    if (callbacks.has(key)) return false;
    callbacks.set(key, callback);
    return true;
  });
  const unregister = vi.fn((key: string) => {
    callbacks.delete(key);
  });
  const dispatch = vi.fn();
  const shortcuts = createGlobalShortcuts({ register, unregister }, dispatch);
  return { callbacks, register, shortcuts, dispatch };
}

describe('global shortcuts', () => {
  it('registers, dispatches and releases every action', async () => {
    const { callbacks, shortcuts, dispatch } = setup();
    expect(await shortcuts.apply(DEFAULT_SHORTCUTS)).toBe(true);
    callbacks.get(DEFAULT_SHORTCUTS.help)?.();
    expect(dispatch).toHaveBeenCalledWith('help');
    await shortcuts.clear();
    expect(callbacks.size).toBe(0);
  });

  it('ignores stale callbacks after release and re-registration', async () => {
    const { callbacks, shortcuts, dispatch } = setup();
    await shortcuts.apply(DEFAULT_SHORTCUTS);
    const old = callbacks.get(DEFAULT_SHORTCUTS.capture);
    await shortcuts.clear();
    await shortcuts.apply(DEFAULT_SHORTCUTS);
    old?.();
    expect(dispatch).not.toHaveBeenCalled();
    callbacks.get(DEFAULT_SHORTCUTS.capture)?.();
    expect(dispatch).toHaveBeenCalledOnce();
  });

  it('keeps existing actions on startup if the new capture key is unavailable', async () => {
    const { shortcuts, register, callbacks } = setup();
    register.mockImplementation((key, callback) => {
      if (key === DEFAULT_SHORTCUTS.capture || callbacks.has(key)) return false;
      callbacks.set(key, callback);
      return true;
    });
    expect(await shortcuts.apply(DEFAULT_SHORTCUTS, true)).toBe(false);
    expect(Object.keys(shortcuts.snapshot())).toEqual([
      'window',
      'pause',
      'stop',
      'help',
    ]);
  });

  it('rejects duplicate and text-compatible shortcuts without changing active ones', async () => {
    const { shortcuts } = setup();
    await shortcuts.apply(DEFAULT_SHORTCUTS);
    expect(
      await shortcuts.apply({
        ...DEFAULT_SHORTCUTS,
        help: DEFAULT_SHORTCUTS.stop,
      }),
    ).toBe(false);
    expect(await shortcuts.apply({ ...DEFAULT_SHORTCUTS, help: 'A' })).toBe(
      false,
    );
    expect(shortcuts.snapshot()).toEqual(DEFAULT_SHORTCUTS);
  });

  it('restores the previous configuration when the OS refuses a new registration', async () => {
    const { shortcuts, register } = setup();
    await shortcuts.apply(DEFAULT_SHORTCUTS);
    register.mockReturnValueOnce(false);
    expect(
      await shortcuts.apply({
        ...DEFAULT_SHORTCUTS,
        help: 'CommandOrControl+Alt+Shift+F7',
      }),
    ).toBe(false);
    expect(shortcuts.snapshot()).toEqual(DEFAULT_SHORTCUTS);
  });
});
