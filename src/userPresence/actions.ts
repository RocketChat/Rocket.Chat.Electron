export const SYSTEM_LOCKING_SCREEN = 'system/locking-screen';
export const SYSTEM_SUSPENDING = 'system/suspending';
export const SYSTEM_UNLOCKING_SCREEN = 'system/unlocking-screen';
export const SYSTEM_RESUMING = 'system/resuming';

export type UserPresenceActionTypeToPayloadMap = {
  [SYSTEM_LOCKING_SCREEN]: void;
  [SYSTEM_SUSPENDING]: void;
  [SYSTEM_UNLOCKING_SCREEN]: void;
  [SYSTEM_RESUMING]: void;
};
