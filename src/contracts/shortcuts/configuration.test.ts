import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SHORTCUTS,
  migrateLegacyShortcuts,
  parseShortcuts,
} from './configuration';

describe('legacy shortcuts', () => {
  it('preserves the four choices and adds F8 when available', () => {
    const legacy = {
      window: DEFAULT_SHORTCUTS.window,
      pause: DEFAULT_SHORTCUTS.pause,
      stop: DEFAULT_SHORTCUTS.stop,
      help: DEFAULT_SHORTCUTS.help,
    };
    expect(migrateLegacyShortcuts(legacy)).toEqual(DEFAULT_SHORTCUTS);
  });

  it('selects a free key when F8 is already used and rejects malformed storage', () => {
    const old = {
      window: DEFAULT_SHORTCUTS.window,
      pause: DEFAULT_SHORTCUTS.pause,
      stop: DEFAULT_SHORTCUTS.stop,
      help: DEFAULT_SHORTCUTS.help,
    };
    const legacy = { ...old, help: DEFAULT_SHORTCUTS.capture };
    const migrated = migrateLegacyShortcuts(legacy);
    expect(migrated).toEqual({
      ...legacy,
      capture: 'CommandOrControl+Alt+Shift+F1',
    });
    expect(parseShortcuts(migrated)).toEqual(migrated);
    expect(migrateLegacyShortcuts({ ...legacy, extra: 'x' })).toBeNull();
    expect(
      migrateLegacyShortcuts({ ...legacy, pause: legacy.stop }),
    ).toBeNull();
  });
});
