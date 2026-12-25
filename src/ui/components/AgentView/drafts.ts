import type { AgentDraft, AgentMention } from '../../../agent/common';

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

// shortcut: images stay in memory only, because image data can be large; save them to disk when a draft must keep them.
/** What is saved of a draft, or null when it holds nothing without its images. */
export const draftToSave = ({
  text,
  links,
  quote,
  mentions,
}: Draft): AgentDraft | null =>
  isDraftEmpty({ text, links, quote, mentions, images: [] })
    ? null
    : { text, links, quote, mentions };

/** Adds what the user put in a draft while its saved part still loaded, which goes last. */
export const withSavedDraft = (
  draft: Draft,
  saved: AgentDraft
): Partial<Draft> => ({
  text: textWithPrompt(saved.text, draft.text),
  links: [...new Set([...saved.links, ...draft.links])],
  quote: draft.quote ?? saved.quote,
  mentions: [...saved.mentions, ...draft.mentions],
});
