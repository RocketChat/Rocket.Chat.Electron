/**
 * Runs a menu action after its menu closed. An open menu holds the focus, and it
 * gives the focus back to its button as it closes, so a field that the action
 * opens at once would not keep the focus.
 */
export const afterMenuCloses = (run?: () => void) => {
  if (run) setTimeout(run);
};
