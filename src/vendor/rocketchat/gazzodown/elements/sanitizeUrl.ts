// Copied from RocketChat/Rocket.Chat packages/gazzodown/src/elements/sanitizeUrl.ts at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
export const sanitizeUrl = (href: string) => {
	if (!href) {
		return '#';
	}

	try {
		const hasProtocol = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(href);

		if (hasProtocol) {
			const url = new URL(href);
			const dangerousProtocols = ['javascript:', 'data:', 'vbscript:'];
			return dangerousProtocols.includes(url.protocol.toLowerCase()) ? '#' : url.href;
		}

		return new URL(href.startsWith('//') ? href : `//${href}`, window.location.href).href;
	} catch {
		return '#';
	}
};
