// The part of core's @rocket.chat/ui-contexts that the copied components use.
// The web client fills these contexts from its server connection; the desktop
// fills them from what the agent panel already knows.
import type { ReactNode } from 'react';
import { createContext, useContext } from 'react';

// A transparent pixel, as in core, for an avatar with no known address.
export const NO_AVATAR =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQYV2Oora39DwAFaQJ3y3rKeAAAAABJRU5ErkJggg==';

type UserAvatarPath = (
  params:
    | { username: string; etag?: string | null }
    | { userId: string; etag?: string | null }
) => string;

export const AvatarUrlContext = createContext<UserAvatarPath>(() => NO_AVATAR);

export const useUserAvatarPath = () => useContext(AvatarUrlContext);

// The agent panel never runs in the embedded layout.
export const useLayout = () => ({ isEmbedded: false });

type ToastMessage =
  | { type: 'success' | 'info' | 'warning'; message: ReactNode; title?: string }
  | { type: 'error'; message: unknown; title?: string };

// The agent panel has no toast bar: a component that confirms an action shows nothing.
export const ToastMessagesContext = createContext<
  (toast: ToastMessage) => void
>(() => undefined);

export const useToastMessageDispatch = () => useContext(ToastMessagesContext);
