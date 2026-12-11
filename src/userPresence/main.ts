import { powerMonitor } from 'electron';

import { handle } from '../ipc/main';
import { dispatch } from '../store';
import {
  SYSTEM_SUSPENDING,
  SYSTEM_LOCKING_SCREEN,
  SYSTEM_RESUMING,
  SYSTEM_UNLOCKING_SCREEN,
} from './actions';

export const setupPowerMonitor = (): void => {
  powerMonitor.addListener('suspend', () => {
    dispatch({ type: SYSTEM_SUSPENDING });
  });

  powerMonitor.addListener('lock-screen', () => {
    dispatch({ type: SYSTEM_LOCKING_SCREEN });
  });

  powerMonitor.addListener('resume', () => {
    dispatch({ type: SYSTEM_RESUMING });
  });

  powerMonitor.addListener('unlock-screen', () => {
    dispatch({ type: SYSTEM_UNLOCKING_SCREEN });
  });

  handle(
    'power-monitor/get-system-idle-state',
    async (_webContents, idleThreshold) =>
      powerMonitor.getSystemIdleState(idleThreshold)
  );
};
