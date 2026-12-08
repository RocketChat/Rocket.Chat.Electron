// Copied from RocketChat/Rocket.Chat packages/ui-client/src/hooks/useEmbeddedLayout.ts at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import { useLayout } from '../../shims/ui-contexts';

export const useEmbeddedLayout = () => useLayout().isEmbedded;
