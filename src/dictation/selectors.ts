import type { RootState } from '../store/rootReducer';

/** Dictation is a Developer Mode experiment: with Developer Mode off it is off everywhere, and the saved choice waits. */
export const isDictationActive = ({
  isDeveloperModeEnabled,
  isDictationSupported,
  isDictationEnabled,
}: Pick<
  RootState,
  'isDeveloperModeEnabled' | 'isDictationSupported' | 'isDictationEnabled'
>): boolean =>
  isDeveloperModeEnabled && isDictationSupported && isDictationEnabled;
