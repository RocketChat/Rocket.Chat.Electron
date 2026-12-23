import type { RootState } from '../store/rootReducer';
import { selectIsDeveloperModeEnabled } from '../ui/selectors';

/** Dictation is a Developer Mode experiment: with Developer Mode off it is off everywhere, and the saved choice waits. */
export const isDictationActive = (state: RootState): boolean =>
  selectIsDeveloperModeEnabled(state) &&
  state.isDictationSupported &&
  state.isDictationEnabled;
