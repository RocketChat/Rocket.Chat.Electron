// An `@` after a letter, a dot or a slash is part of an email address or a path. Letters of
// any script, for workspaces that allow UTF-8 usernames.
const MENTION = /(^|[^\p{L}\p{N}_@./-])(@[\p{L}\p{N}_.-]*[\p{L}\p{N}_])/gu;
// The workspace's group mentions name no person.
const GROUP_MENTIONS = new Set(['all', 'here']);
const SKIPPED = 'a, code, pre, [data-agent-user]';
// The classes of the workspace's mention highlight (MessageHighlight variant='other' clickable).
const HIGHLIGHT =
  'rcx-message__highlight rcx-message__highlight--other rcx-message__highlight--clickable';

/** A person the agent read in the workspace. */
export type KnownPerson = { username: string; name?: string };

/** Wraps each match of `pattern` (group 1: the text before, group 2: the name) in a span that opens the person's card. */
const markMatches = (
  root: HTMLElement,
  pattern: RegExp,
  usernameOf: (found: string) => string | undefined,
  className?: string
): HTMLElement[] => {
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
    for (const match of text.matchAll(pattern)) {
      const [, before, found] = match;
      const username = usernameOf(found);
      if (!username) continue;
      const start = (match.index ?? 0) + before.length;
      const mention = root.ownerDocument.createElement('span');
      mention.textContent = found;
      if (className) mention.className = className;
      mention.dataset.agentUser = username;
      mention.tabIndex = 0;
      mention.setAttribute('role', 'button');
      mention.setAttribute('aria-haspopup', 'dialog');
      parts.push(text.slice(end, start), mention);
      end = start + found.length;
    }
    if (parts.length === 0) return [];
    parts.push(text.slice(end));
    node.replaceWith(...parts.filter((part) => part !== ''));
    return parts.filter(
      (part): part is HTMLElement => typeof part !== 'string'
    );
  });
};

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The names of known people as written in an answer: a username that cannot
 * be a plain word (it has a digit, `.`, `_` or `-`), and a display name of two
 * words or more. A one-word name, such as "Diego" or "support", is too often a
 * plain word.
 */
const knownNames = (people: KnownPerson[]) => {
  const usernameByText = new Map<string, string>();
  for (const { username, name } of people) {
    if (/[\d._-]/.test(username)) usernameByText.set(username, username);
    const fullName = name?.trim();
    if (fullName && /\s/.test(fullName)) usernameByText.set(fullName, username);
  }
  if (usernameByText.size === 0) return null;
  // The longest text first, so "ana.b2" wins over "ana.b".
  const texts = [...usernameByText.keys()]
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp);
  return {
    usernameByText,
    pattern: new RegExp(
      `(^|[^\\p{L}\\p{N}_@./-])(${texts.join('|')})(?![\\p{L}\\p{N}_-]|\\.[\\p{L}\\p{N}])`,
      'gu'
    ),
  };
};

/**
 * Marks each person in the answer's text, outside links and code, so the user
 * can open their card: each `@username`, and the usernames and full names of
 * the people the agent read.
 */
export const markUserMentions = (
  root: HTMLElement,
  people: KnownPerson[] = []
): HTMLElement[] => {
  const mentions = markMatches(
    root,
    MENTION,
    (found) => {
      const username = found.slice(1);
      return GROUP_MENTIONS.has(username.toLowerCase()) ? undefined : username;
    },
    HIGHLIGHT
  );
  const known = knownNames(people);
  if (!known) return mentions;
  return [
    ...mentions,
    ...markMatches(root, known.pattern, (found) =>
      known.usernameByText.get(found)
    ),
  ];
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
