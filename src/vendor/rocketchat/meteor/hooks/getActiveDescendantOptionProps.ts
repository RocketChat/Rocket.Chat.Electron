// Copied from RocketChat/Rocket.Chat apps/meteor/client/hooks/getActiveDescendantOptionProps.ts at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
/**
 * Props that render a listbox option as its combobox's active descendant, and hand it to the pointer when the pointer moves over it.
 */
export const getActiveDescendantOptionProps = (isActive: boolean, focusVisible: boolean, activate: () => void) => ({
	'focused': isActive,
	'focusVisible': focusVisible && isActive,
	'aria-selected': isActive,
	'tabIndex': -1,
	'onPointerMove': () => {
		if (!isActive || focusVisible) {
			activate();
		}
	},
});
