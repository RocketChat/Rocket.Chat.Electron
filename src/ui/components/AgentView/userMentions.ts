// An `@` after a letter, a dot or a slash is part of an email address or a path.
const MENTION = /(^|[^\w@./-])@([\w.-]*\w)/g;
// The workspace's group mentions name no person.
const GROUP_MENTIONS = new Set(['all', 'here']);
const SKIPPED = 'a, code, pre, [data-agent-user]';

/** Marks each `@username` in the answer's text, outside links and code, as a person the user can open a card for. */
export const markUserMentions = (root: HTMLElement): HTMLElement[] => {
  const walker = root.ownerDocument.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT
  );
  const textNodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.parentElement?.closest(SKIPPED)) textNodes.push(node as Text);
  }
  return textNodes.flatMap((node) => {
    const text = node.textContent ?? '';
    const parts: (string | HTMLElement)[] = [];
    let end = 0;
    for (const match of text.matchAll(MENTION)) {
      const [, before, username] = match;
      if (GROUP_MENTIONS.has(username.toLowerCase())) continue;
      const start = (match.index ?? 0) + before.length;
      const mention = root.ownerDocument.createElement('span');
      mention.textContent = `@${username}`;
      // The classes of the workspace's mention highlight (MessageHighlight variant='other' clickable).
      mention.className =
        'rcx-message__highlight rcx-message__highlight--other rcx-message__highlight--clickable';
      mention.dataset.agentUser = username;
      mention.tabIndex = 0;
      mention.setAttribute('role', 'button');
      mention.setAttribute('aria-haspopup', 'dialog');
      parts.push(text.slice(end, start), mention);
      end = start + username.length + 1;
    }
    if (parts.length === 0) return [];
    parts.push(text.slice(end));
    node.replaceWith(...parts.filter((part) => part !== ''));
    return parts.filter(
      (part): part is HTMLElement => typeof part !== 'string'
    );
  });
};

/** Allows at most `limit` actions in any `windowMs`; each allowed action counts. */
export const createBudget = (limit: number, windowMs: number) => {
  const times: number[] = [];
  return (now = Date.now()) => {
    while (times.length > 0 && now - times[0] >= windowMs) times.shift();
    if (times.length >= limit) return false;
    times.push(now);
    return true;
  };
};
