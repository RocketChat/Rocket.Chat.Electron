import type {
  E2EESearchSettings,
  E2EESearchSettingsPatch,
} from '../../../../../e2eeSearch/types';

export const KEY = 'settings.options.e2eeSearchSettings';

// Resolves with the settings that the main process saved, or undefined when
// the change did not reach it.
export type Update = (
  patch: E2EESearchSettingsPatch
) => Promise<E2EESearchSettings | undefined>;
