// Sets agent settings for one take, and puts the user's values back after it.
//
//   import { restoreAgentSettings, applyAgentSettings } from './lib/agentSettings.mjs';
//   export const prepare = (t) => applyAgentSettings(t, { todosEnabled: false });
//   export const restore = (t) => restoreAgentSettings(t);

const isObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

// The settings action replaces each top-level key, so a patch of an object key carries the rest of that object.
export const merge = (base, patch) =>
  isObject(patch)
    ? {
        ...(isObject(base) ? base : {}),
        ...Object.fromEntries(
          Object.entries(patch).map(([key, value]) => [
            key,
            merge(base?.[key], value),
          ])
        ),
      }
    : patch;

export const readAgentSettings = (t) =>
  t.main(
    `return JSON.parse(process.mainModule.require('fs').readFileSync(electron.app.getPath('userData') + '/config.json', 'utf8')).agentSettings ?? {};`
  );

const dispatch = (t, payload) =>
  t.main(
    `await electron.ipcMain._invokeHandlers.get('redux/action-dispatched')({ sender: wc }, { type: 'agent/settings-changed', payload: ${JSON.stringify(payload)} }); await new Promise((r) => setTimeout(r, 600));`
  );

let saved = null;

export const applyAgentSettings = (t, patch) => {
  const current = readAgentSettings(t);
  const missing = Object.keys(patch).filter((key) => !(key in current));
  if (missing.length) {
    throw new Error(
      `The saved agent settings have no ${missing.join(', ')}. Change one agent setting in the app, then run the tour again.`
    );
  }
  const next = Object.fromEntries(
    Object.keys(patch).map((key) => [key, merge(current[key], patch[key])])
  );
  const before = Object.fromEntries(
    Object.keys(patch).map((key) => [key, current[key]])
  );
  if (JSON.stringify(next) === JSON.stringify(before)) return;
  saved = before;
  dispatch(t, next);
};

// Safe to call when applyAgentSettings() failed or changed nothing.
export const restoreAgentSettings = (t) => {
  if (!saved) return;
  const before = saved;
  saved = null;
  dispatch(t, before);
};
