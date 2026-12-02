import type { E2EESearchSettingsPatch } from '../../../../../e2eeSearch/types';

export const KEY = 'settings.options.e2eeSearchSettings';

export type Update = (patch: E2EESearchSettingsPatch) => void;
