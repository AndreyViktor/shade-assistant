import {
  SHORTCUT_ACTIONS,
  parseShortcuts,
} from '../../contracts/shortcuts/configuration';
import type {
  ShortcutAction,
  ShortcutConfiguration,
} from '../../contracts/shortcuts/configuration';

export interface ShortcutRegistry {
  register(accelerator: string, callback: () => void): boolean;
  unregister(accelerator: string): void;
}

export function createGlobalShortcuts(
  registry: ShortcutRegistry,
  dispatch: (action: ShortcutAction) => void,
  actions: readonly ShortcutAction[] = SHORTCUT_ACTIONS,
) {
  let active: Partial<ShortcutConfiguration> = {};
  function clear() {
    for (const value of Object.values(active)) registry.unregister(value);
    active = {};
  }
  function apply(
    configuration: ShortcutConfiguration,
    allowPartial = false,
  ): boolean {
    if (!parseShortcuts(configuration)) return false;
    const previous = { ...active };
    let failedAction: ShortcutAction | undefined;
    clear();
    try {
      for (const action of actions) {
        const accelerator = configuration[action];
        failedAction = action;
        if (!registry.register(accelerator, () => dispatch(action)))
          throw new Error('SHORTCUT_UNAVAILABLE');
        active[action] = accelerator;
      }
      return true;
    } catch {
      clear();
      // A new capture conflict must not disable the four existing shortcuts on startup.
      if (
        allowPartial &&
        failedAction === 'capture' &&
        Object.keys(previous).length === 0
      ) {
        for (const action of actions) {
          if (action === 'capture') continue;
          const accelerator = configuration[action];
          try {
            if (registry.register(accelerator, () => dispatch(action)))
              active[action] = accelerator;
          } catch {
            // Report partial registration to the settings panel.
          }
        }
        return false;
      }
      for (const action of actions) {
        const accelerator = previous[action];
        if (!accelerator) continue;
        try {
          if (registry.register(accelerator, () => dispatch(action)))
            active[action] = accelerator;
        } catch {
          // A competing application can claim an accelerator during rollback.
        }
      }
      return false;
    }
  }
  return { apply, clear, snapshot: () => ({ ...active }) };
}
