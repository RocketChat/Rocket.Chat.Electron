// Copied from RocketChat/Rocket.Chat packages/ui-composer/src/MessageComposer/MessageComposerToolbarActions.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import { useToolbar } from '@react-aria/toolbar';
import { ButtonGroup } from '@rocket.chat/fuselage';
import { useRef, type ComponentProps } from 'react';

const MessageComposerToolbarActions = (props: ComponentProps<typeof ButtonGroup>) => {
	const ref = useRef(null);
	const { toolbarProps } = useToolbar(props, ref);

	return (
		<ButtonGroup role='toolbar' small ref={ref} {...toolbarProps}>
			{props.children}
		</ButtonGroup>
	);
};

export default MessageComposerToolbarActions;
