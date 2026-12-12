import type { AgentMention } from '../../../agent/common';

export type Draft = {
  text: string;
  links: string[];
  quote: string | null;
  images: string[];
  mentions: AgentMention[];
};

export type Drafts = Record<string, Draft>;

export const EMPTY_DRAFT: Draft = {
  text: '',
  links: [],
  quote: null,
  images: [],
  mentions: [],
};

const STORAGE_KEY = 'agent-drafts';

/**
 * A conversation keeps its own draft. A new conversation has one draft for each
 * workspace and token user, and none while that user is unknown, so that another
 * user of the workspace never sees it.
 */
export const draftKey = (
  conversationId: string | null,
  workspaceUrl: string | null,
  tokenUserId: string | null
): string | null => {
  if (conversationId) return conversationId;
  return workspaceUrl && tokenUserId
    ? `new:${workspaceUrl}:${tokenUserId}`
    : null;
};

/**
 * Puts a prompt in a draft text. The prompt replaces an empty text, and follows text the
 * user wrote on a new line. A text that already has the prompt stays as it is.
 */
export const textWithPrompt = (
  text: string,
  prompt: string | undefined
): string => {
  if (!prompt || text.includes(prompt)) return text;
  return text.trim() === '' ? prompt : `${text.trimEnd()}\n${prompt}`;
};

/** True when the composer has nothing to send. */
export const isDraftEmpty = ({ text, links, quote, images }: Draft) =>
  text === '' && links.length === 0 && !quote && images.length === 0;

/** Changes one draft; a draft left empty is removed. */
export const changeDraft = (
  drafts: Drafts,
  key: string,
  change: Partial<Draft> | ((draft: Draft) => Partial<Draft>)
): Drafts => {
  const current = drafts[key] ?? EMPTY_DRAFT;
  const next = {
    ...current,
    ...(typeof change === 'function' ? change(current) : change),
  };
  const { [key]: _removed, ...others } = drafts;
  return isDraftEmpty(next) ? others : { ...others, [key]: next };
};

// shortcut: the startup migration of the root window clears file:// localStorage, so drafts survive a window reload but not an app restart; move them to the main-process store when they must.
/** The drafts saved by the last write, without images. */
export const loadDrafts = (): Drafts => {
  try {
    const saved: unknown = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? '{}'
    );
    if (!saved || typeof saved !== 'object') return {};
    return Object.fromEntries(
      Object.entries(saved).map(([key, draft]) => [
        key,
        { ...EMPTY_DRAFT, ...(draft as Partial<Draft>), images: [] },
      ])
    );
  } catch {
    return {};
  }
};

// Saved again, they could replace what the other window wrote in the meantime.
const receivedDrafts = new WeakSet<Drafts>();

// shortcut: images stay in memory only, because image data can be large; save them to disk when a draft must keep them.
/** Saves the drafts that still hold something without their images. */
export const saveDrafts = (drafts: Drafts): void => {
  if (receivedDrafts.has(drafts)) return;
  const saved = Object.fromEntries(
    Object.entries(drafts).flatMap(([key, draft]) => {
      const kept = { ...draft, images: [] };
      return isDraftEmpty(kept) ? [] : [[key, kept]];
    })
  );
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  } catch {
    // A full or blocked storage keeps the drafts for this session only.
  }
};

/** Takes the drafts that another window saves, and keeps the images of this window. */
export const listenToSavedDrafts = (
  setDrafts: (change: (current: Drafts) => Drafts) => void
): (() => void) => {
  const handleStorage = ({ key }: StorageEvent) => {
    if (key !== STORAGE_KEY) return;
    const saved = loadDrafts();
    setDrafts((current) => {
      const next = { ...saved };
      Object.entries(current).forEach(([id, { images }]) => {
        if (images.length > 0) {
          next[id] = { ...(saved[id] ?? EMPTY_DRAFT), images };
        }
      });
      receivedDrafts.add(next);
      return next;
    });
  };
  window.addEventListener('storage', handleStorage);
  return () => window.removeEventListener('storage', handleStorage);
};
