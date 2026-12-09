import {
  SHORTCUT_ACTIONS,
  parseShortcuts,
} from '../../contracts/shortcuts/configuration';
import type {
  ShortcutAction,
  ShortcutConfiguration,
} from '../../contracts/shortcuts/configuration';

export interface ShortcutRegistry {
  register(
    accelerator: string,
    callback: () => void,
    action: ShortcutAction,
  ): boolean | Promise<boolean>;
  unregister(accelerator: string, action: ShortcutAction): void | Promise<void>;
}

export function createGlobalShortcuts(
  registry: ShortcutRegistry,
  dispatch: (action: ShortcutAction) => void,
  actions: readonly ShortcutAction[] = SHORTCUT_ACTIONS,
) {
  let active: Partial<ShortcutConfiguration> = {};
  let generation = 0;
  async function clear() {
    generation += 1;
    const old = active;
    active = {};
    for (const action of actions) {
      const value = old[action];
      if (value) await registry.unregister(value, action);
    }
  }
  async function apply(
    configuration: ShortcutConfiguration,
    allowPartial = false,
  ): Promise<boolean> {
    if (!parseShortcuts(configuration)) return false;
    const previous = { ...active };
    let failedAction: ShortcutAction | undefined;
    await clear();
    const token = generation;
    const callback = (action: ShortcutAction, accelerator: string) => () => {
      if (token === generation && active[action] === accelerator)
        dispatch(action);
    };
    try {
      for (const action of actions) {
        const accelerator = configuration[action];
        failedAction = action;
        if (
          !(await registry.register(
            accelerator,
            callback(action, accelerator),
            action,
          ))
        )
          throw new Error('SHORTCUT_UNAVAILABLE');
        active[action] = accelerator;
      }
      return true;
    } catch {
      await clear();
      const restoreToken = generation;
      const restore =
        allowPartial &&
        failedAction === 'capture' &&
        Object.keys(previous).length === 0
          ? configuration
          : previous;
      for (const action of actions) {
        if (restore === configuration && action === 'capture') continue;
        const accelerator = restore[action];
        if (!accelerator) continue;
        try {
          if (
            await registry.register(
              accelerator,
              () => {
                if (
                  restoreToken === generation &&
                  active[action] === accelerator
                )
                  dispatch(action);
              },
              action,
            )
          )
            active[action] = accelerator;
        } catch {
          /* A competing application can claim a key during rollback. */
        }
      }
      return false;
    }
  }
  return { apply, clear, snapshot: () => ({ ...active }) };
}
