// Copied from RocketChat/Rocket.Chat packages/gazzodown/src/code/CodeElement.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import PlainSpan from '../elements/PlainSpan';

export type CodeElementProps = {
	code: string;
};

const CodeElement = ({ code }: CodeElementProps) => (
	<code className='code-colors inline'>
		<PlainSpan text={code} />
	</code>
);

export default CodeElement;
