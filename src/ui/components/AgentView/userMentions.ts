/** A person the agent read in the workspace. */
export type KnownPerson = { username: string; name?: string };

/**
 * The people an answer names. Each holds `@` and the username for a mention,
 * or `~` and the username for a name written without @.
 */
export const USER_MENTION = '[data-uid^="@"], [data-uid^="~"]';

/** The username of a person that an answer names. */
export const mentionedUsername = (mention: HTMLElement) =>
  mention.dataset.uid?.slice(1) ?? '';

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
 * Splits an answer's text at the usernames and full names of the people the
 * agent read, so the user can open their card.
 */
export const knownNameSplitter = (people: KnownPerson[]) => {
  const known = knownNames(people);
  return (text: string): (string | { text: string; username: string })[] => {
    if (!known) return [text];
    const parts: (string | { text: string; username: string })[] = [];
    let end = 0;
    for (const match of text.matchAll(known.pattern)) {
      const [, before, found] = match;
      const username = known.usernameByText.get(found);
      if (!username) continue;
      const start = (match.index ?? 0) + before.length;
      parts.push(text.slice(end, start), { text: found, username });
      end = start + found.length;
    }
    parts.push(text.slice(end));
    return parts.filter((part) => part !== '');
  };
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
