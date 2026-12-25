// Copied from RocketChat/Rocket.Chat packages/gazzodown/src/katex/KatexErrorBoundary.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import colors from '@rocket.chat/fuselage-tokens/dist/colors.json';
import styled from '@rocket.chat/styled';
import type { PropsWithChildren } from 'react';
import { useState } from 'react';
import { ErrorBoundary } from 'react-error-boundary';

export type KatexErrorBoundaryProps = PropsWithChildren<{ code: string }>;

const Fallback = styled('span')`
	text-decoration: underline;
	text-decoration-color: ${colors.r400};
`;

const KatexErrorBoundary = ({ children, code }: KatexErrorBoundaryProps) => {
	const [error, setError] = useState<unknown>(null);
	return (
		<ErrorBoundary onError={setError} fallback={<Fallback title={(error as Error)?.message}>{code}</Fallback>}>
			{children}
		</ErrorBoundary>
	);
};

export default KatexErrorBoundary;
