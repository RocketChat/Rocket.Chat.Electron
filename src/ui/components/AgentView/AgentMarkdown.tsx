import styled from '@emotion/styled';
import { Icon } from '@rocket.chat/fuselage';
import type * as MessageParser from '@rocket.chat/message-parser';
import { parse } from '@rocket.chat/message-parser';
import type { TFunction } from 'i18next';
import {
  Suspense,
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import { invoke } from '../../../ipc/renderer';
import type { RootState } from '../../../store/rootReducer';
import type { UserMention } from '../../../vendor/rocketchat/gazzodown';
import {
  Markup,
  MarkupInteractionContext,
} from '../../../vendor/rocketchat/gazzodown';
import { AgentImage } from './AgentImage';
import { BlockBar } from './BlockBar';
import { useSeenPeople, useUserCard } from './UserCard';
import { CODE_COLORS } from './codeHighlight';
import type { KnownPerson } from './userMentions';
import {
  knownNameSplitter,
  RealNamesContext,
  USER_MENTION,
} from './userMentions';
import type { WorkspaceLinkChip } from './workspaceLinks';
import {
  absoluteWorkspacePath,
  ConversationWorkspaceContext,
  chipForWorkspaceLink,
  chipsForAnswerLinks,
} from './workspaceLinks';

// The parser never writes these, so a real mention cannot take the place of a slot or a name.
const SLOT_KEY = '\u0000slot:';
const NAME_KEY = '\u0000name:';
// The `data-uid` of a slot's empty mention.
const SLOT_UID = 'agent-slot:';

type Token = { type?: string; value?: unknown; fallback?: unknown };

/** What the desktop draws in place of a token: an image it loads itself, or a chip for a workspace link. */
type Slot =
  | { kind: 'image'; src: string; alt: string; compact: boolean }
  | { kind: 'chip'; href: string; chip: WorkspaceLinkChip };

type Answer = {
  tokens: MessageParser.Root;
  slots: Slot[];
  users: Map<string, UserMention>;
};

const isToken = (node: unknown): node is Token =>
  typeof node === 'object' && node !== null && !Array.isArray(node);

/** The text a reader sees in a token, such as a link's label. */
const textOf = (node: unknown): string => {
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (!isToken(node)) return '';
  return typeof node.value === 'string' ? node.value : textOf(node.value);
};

const linksOf = (node: unknown, found: Token[] = []): Token[] => {
  if (Array.isArray(node)) for (const child of node) linksOf(child, found);
  else if (isToken(node) && node.type === 'LINK') found.push(node);
  else if (isToken(node) && node.type !== 'CODE' && node.type !== 'INLINE_CODE')
    for (const child of Object.values(node)) linksOf(child, found);
  return found;
};

const userMention = (key: string) => ({
  type: 'MENTION_USER',
  value: { type: 'PLAIN_TEXT', value: key },
});

// Images that stand alone together in one paragraph show side by side.
const isGallery = (inlines: Token[]) =>
  inlines.filter(({ type }) => type === 'IMAGE').length > 1 &&
  inlines.every(
    ({ type, value }) =>
      type === 'IMAGE' || (type === 'PLAIN_TEXT' && !String(value).trim())
  );

const parseAnswer = (text: string): MessageParser.Root => {
  try {
    return parse(text);
  } catch {
    return text.split('\n').map((line) => ({
      type: 'PARAGRAPH' as const,
      value: [{ type: 'PLAIN_TEXT' as const, value: line }],
    }));
  }
};

// The parser links only a target with a scheme, so `[label](/group/name)` stays text.
const RELATIVE_LINK = /\[([^[\]\n]*)\]\((\/[^\s()]*)\)/g;

/** The text cut at each `[label](/path)` that shows a chip in the conversation's workspace; undefined when none does. */
const withRelativeLinks = (
  text: string,
  workspaceUrl: string,
  workspaceUrls: string[]
): Token[] | undefined => {
  const parts: Token[] = [];
  let last = 0;
  for (const match of text.matchAll(RELATIVE_LINK)) {
    const [whole, label, target] = match;
    const href = absoluteWorkspacePath(target, workspaceUrl);
    if (!href || !chipForWorkspaceLink(href, workspaceUrls, label)) continue;
    if (match.index > last)
      parts.push({ type: 'PLAIN_TEXT', value: text.slice(last, match.index) });
    parts.push({
      type: 'LINK',
      value: {
        src: { type: 'PLAIN_TEXT', value: href },
        label: [{ type: 'PLAIN_TEXT', value: label }],
      },
    });
    last = match.index + whole.length;
  }
  if (last === 0) return undefined;
  if (last < text.length)
    parts.push({ type: 'PLAIN_TEXT', value: text.slice(last) });
  return parts;
};

/** Turns each relative room link of the text into a link, so that it gets the chip of its full link. */
const linkRelativePaths = (
  node: unknown,
  workspaceUrl: string,
  workspaceUrls: string[]
): unknown => {
  if (Array.isArray(node))
    return node.flatMap((child) =>
      isToken(child) &&
      child.type === 'PLAIN_TEXT' &&
      typeof child.value === 'string'
        ? withRelativeLinks(child.value, workspaceUrl, workspaceUrls) ?? [child]
        : [linkRelativePaths(child, workspaceUrl, workspaceUrls)]
    );
  // Code and an existing link or image keep their text as it is written.
  if (
    !isToken(node) ||
    ['CODE', 'INLINE_CODE', 'LINK', 'IMAGE'].includes(node.type ?? '')
  )
    return node;
  return Object.fromEntries(
    Object.entries(node).map(([name, value]) => [
      name,
      linkRelativePaths(value, workspaceUrl, workspaceUrls),
    ])
  );
};

/**
 * The answer as core's message tokens. Core's renderer would load an image
 * itself and has no chip for a link, so each image and each workspace link
 * becomes an empty user mention: a slot that the desktop fills. The names of
 * the people the agent read become user mentions.
 */
const prepareAnswer = (
  text: string,
  {
    people,
    workspaceUrls,
    ownWorkspaceUrl,
    withImages,
    nameOf,
  }: {
    people: KnownPerson[];
    workspaceUrls: string[];
    /** The workspace of the conversation, where a relative link points. */
    ownWorkspaceUrl: string | null;
    withImages: boolean;
    /** The name that shows for a username. */
    nameOf: (username: string) => string;
  }
): Answer => {
  const parsed = (
    ownWorkspaceUrl
      ? linkRelativePaths(parseAnswer(text), ownWorkspaceUrl, workspaceUrls)
      : parseAnswer(text)
  ) as MessageParser.Root;
  const links = linksOf(parsed);
  const chips = chipsForAnswerLinks(
    links.map((link) => {
      const { src, label } = link.value as MessageParser.Link['value'];
      return { href: src.value, text: textOf(label) };
    }),
    workspaceUrls
  );
  const chipOf = new Map(links.map((link, index) => [link, chips[index]]));
  const splitNames = knownNameSplitter(people);
  const slots: Slot[] = [];
  const users = new Map<string, UserMention>();
  const toSlot = (slot: Slot) => {
    const key = `${SLOT_KEY}${slots.length}`;
    users.set(key, { _id: `${SLOT_UID}${slots.length}`, username: '' });
    slots.push(slot);
    return userMention(key);
  };

  const map = (node: unknown, compact = false): unknown => {
    if (Array.isArray(node))
      return node.flatMap((child) => {
        // The parser keeps the end of a sentence in `@name.`: the stop goes back to the text.
        if (isToken(child) && child.type === 'MENTION_USER') {
          const name = String((child.value as { value: unknown }).value);
          const stop = /[.,;:!?)]+$/.exec(name)?.[0];
          if (stop && stop.length < name.length)
            return [
              {
                ...child,
                value: {
                  type: 'PLAIN_TEXT',
                  value: name.slice(0, -stop.length),
                },
              },
              { type: 'PLAIN_TEXT', value: stop },
            ];
        }
        if (!isToken(child) || child.type !== 'PLAIN_TEXT')
          return [map(child, compact)];
        return splitNames(String(child.value)).map((part) => {
          if (typeof part === 'string')
            return { type: 'PLAIN_TEXT', value: part };
          const key = `${NAME_KEY}${users.size}`;
          users.set(key, {
            _id: `~${part.username}`,
            username:
              part.text === part.username ? nameOf(part.username) : part.text,
          });
          return userMention(key);
        });
      });
    if (!isToken(node)) return node;
    switch (node.type) {
      case 'CODE':
      case 'INLINE_CODE':
        return node;
      case 'IMAGE': {
        const { src, label } = node.value as MessageParser.Image['value'];
        const alt = textOf(label);
        // The alt text is only a fallback for a view without a conversation.
        if (!withImages) return { type: 'PLAIN_TEXT', value: alt || src.value };
        return toSlot({ kind: 'image', src: src.value, alt, compact });
      }
      case 'LINK': {
        const chip = chipOf.get(node);
        if (!chip) return node;
        const { src } = node.value as MessageParser.Link['value'];
        return toSlot({ kind: 'chip', href: src.value, chip });
      }
      case 'PARAGRAPH':
        return {
          ...node,
          value: map(node.value, isGallery(node.value as Token[])),
        };
      default:
        return Object.fromEntries(
          Object.entries(node).map(([name, value]) => [name, map(value)])
        );
    }
  };

  // A code block or a table has its own margins: the blank lines around it would double the gap.
  const isFramed = (block: Token | undefined) =>
    block?.type === 'CODE' || block?.type === 'TABLE';
  const mapped = map(parsed) as Token[];
  const blocks: Token[] = [];
  let pendingBreaks: Token[] = [];
  for (const block of mapped) {
    if (block.type === 'LINE_BREAK') {
      pendingBreaks.push(block);
      continue;
    }
    if (!isFramed(block) && !isFramed(blocks[blocks.length - 1]))
      blocks.push(...pendingBreaks);
    pendingBreaks = [];
    blocks.push(block);
  }
  if (!isFramed(blocks[blocks.length - 1])) blocks.push(...pendingBreaks);

  return { tokens: blocks as MessageParser.Root, slots, users };
};

/** The language label and the text to copy of a code block or a table. */
const blockBarOf = (block: Token, text: string) => {
  if (block.type === 'CODE') {
    const { language, value } = block as MessageParser.Code;
    return {
      label: language && language !== 'none' ? language : '',
      copyText: value.map((line) => line.value.value).join('\n'),
    };
  }
  if (block.type === 'TABLE')
    return {
      label: '',
      copyText: Array.isArray(block.fallback)
        ? text.slice(block.fallback[0], block.fallback[1])
        : undefined,
    };
  return null;
};

// The card opens from `useUserCard`; a handler makes the name a button.
const openCard = () => undefined;

const Body = styled.div`
  overflow-wrap: anywhere;
  min-width: 0;

  /* Core's message styles for code, from its own stylesheet, which the desktop does not load. */
  & .copyonly {
    display: none;
  }

  /* Only core's code: the desktop parts inside the answer keep their own look. */
  & code.code-colors {
    font-family: Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New',
      monospace;
    font-size: 13px;
    font-weight: 600;
    white-space: pre-wrap;
    overflow-wrap: break-word;
    border-width: 1px;
    border-style: solid;
    border-radius: 4px;
    direction: ltr;
    unicode-bidi: embed;
  }

  & code.inline {
    padding: 0.05rem 0.2rem;
  }

  & .code-colors {
    color: var(--rcx-color-font-default);
    border-color: var(--rcx-color-stroke-extra-light);
    background-color: var(--rcx-color-surface-neutral);
  }

  & pre {
    display: block;
    margin: 0;
  }

  & pre > code.code-colors {
    display: block;
    padding: 8px;
    border: none;
    border-radius: 0;
    overflow-x: auto;
  }

  ${CODE_COLORS}

  & a {
    color: var(--rcx-color-font-info);
  }

  /* Core resets these margins for the whole page; the desktop does not. */
  & :is(h1, h2, h3, h4, p, blockquote) {
    margin: 0;
  }

  /* An agent writes long list items: a wrapped line starts under the text, not under the marker. */
  & :is(ul, ol) {
    --marker-width: 24px;
  }

  & ol {
    --marker-width: 32px;
  }

  & :is(ul:not(.task-list), ol) > li {
    padding-inline-start: var(--marker-width);
  }

  /* A marker wider than its column, such as 10., moves the text. */
  & :is(ul:not(.task-list), ol) > li::before {
    display: inline-block;
    box-sizing: border-box;
    min-width: var(--marker-width);
    margin-inline-start: calc(-1 * var(--marker-width));
  }

  & a[data-agent-chip] .rcx-icon {
    vertical-align: text-bottom;
    margin-inline-end: 2px;
  }

  /* The empty mention that holds a slot: only what the desktop draws shows. */
  &&& [data-uid^='${SLOT_UID}'],
  &&& [data-uid^='${SLOT_UID}']:hover {
    display: contents;
    cursor: auto;
    white-space: normal;
    font-weight: 400;
    color: inherit;
    text-decoration: none;
  }

  & [data-agent-image] {
    display: block;
    margin-block: 4px;
  }

  & [data-agent-image][data-compact] {
    display: inline-block;
    vertical-align: top;
    margin-inline-end: 8px;
  }

  /* A name written without @ keeps the text's look and opens the card like a link. */
  &&& [data-uid^='~'] {
    color: inherit;
    font-weight: inherit;
    white-space: normal;
  }

  & [data-agent-block] {
    margin-block: 4px 8px;
    border: 1px solid var(--rcx-color-stroke-extra-light);
    border-radius: 4px;
    overflow: hidden;
  }

  & [data-agent-block-bar] {
    padding: 2px 4px 2px 8px;
    background-color: var(--rcx-color-surface-tint);
    border-bottom: 1px solid var(--rcx-color-stroke-extra-light);
  }

  /* The bar has the Copy button, so core's own button on the code is not shown. */
  & [data-agent-block] pre > span:first-child {
    display: none;
  }

  /* A table has no bar row: its Copy button sits over the end of the header row. */
  & [data-agent-block]:has(> [data-agent-table-scroll]) {
    position: relative;
  }

  &
    [data-agent-block]:has(> [data-agent-table-scroll])
    > [data-agent-block-bar] {
    position: absolute;
    inset-block-start: 0;
    inset-inline-end: 0;
    z-index: 1;
    padding: 4px;
    border-bottom: none;
  }

  & [data-agent-table-scroll] {
    overflow-x: auto;
    container-type: inline-size;
  }

  /* The edge that hides more columns fades out.
     shortcut: the fade sides assume left-to-right text; flip them for a right-to-left answer if one shows. */
  & [data-agent-table-scroll][data-fade-end] {
    mask-image: linear-gradient(to right, #000 calc(100% - 32px), transparent);
  }

  & [data-agent-table-scroll][data-fade-start] {
    mask-image: linear-gradient(to right, transparent, #000 32px);
  }

  & [data-agent-table-scroll][data-fade-start][data-fade-end] {
    mask-image: linear-gradient(
      to right,
      transparent,
      #000 32px,
      #000 calc(100% - 32px),
      transparent
    );
  }

  /* Each column keeps its words on one line up to 240 px, and the box scrolls sideways. A narrow table fills its box. */
  & [data-agent-table-scroll] table {
    width: max-content;
    min-width: 100%;
    overflow-wrap: normal;
  }

  & [data-agent-table-scroll] :is(th, td) {
    max-width: 240px;
    vertical-align: top;
  }

  /* The first column (often a date) leaves room for the others. */
  & [data-agent-table-scroll] tr > :first-child {
    max-width: min(240px, 40cqi);
  }

  /* Room for the Copy button when the table scrolls to its end. */
  & [data-agent-table-scroll] tr:first-child > :last-child {
    padding-inline-end: 32px;
  }
`;

// The icon names the kind, so a room label drops its own # or @.
const chipIcon = ({ kind, room, live }: WorkspaceLinkChip) => {
  if (kind !== 'room') return kind;
  if (live) return 'headset';
  return room?.startsWith('#') ? 'hashtag' : 'at';
};

/** A link to a room, message or thread of an added workspace, shown like a room mention. */
const linkChip = (t: TFunction, href: string, chip: WorkspaceLinkChip) => {
  const { kind, room: name, label, live } = chip;
  const room = live ? t('agent.view.live') : name;
  let text: string;
  if (kind === 'room' && (label ?? room))
    text = (label ?? room ?? '').replace(/^[#@]/, '');
  // Code marks do not render inside a link.
  else if (label) text = label.replaceAll('`', '');
  else if (!room) text = t(`agent.linkChip.direct.${kind}`);
  else text = t(`agent.linkChip.${kind}`, { room });
  return (
    <a href={href} title={href} data-agent-chip='' data-agent-chip-kind={kind}>
      <Icon name={chipIcon(chip)} size='x16' />
      {text}
    </a>
  );
};

/** Agent text is untrusted: core's renderer escapes it, the main process opens its links, and its images load through the main process. */
export const AgentMarkdown = ({
  text,
  conversationId,
}: {
  text: string;
  conversationId: string | null;
}) => {
  const { t } = useTranslation();
  const body = useRef<HTMLDivElement | null>(null);
  // A streamed answer can skip the chunks that arrive while the last one still renders.
  const shownText = useDeferredValue(text);
  // The node each slot renders into, so an unchanged image keeps its load, approval and viewer.
  const slotNodes = useRef(new Map<string, HTMLElement>());
  const [shownSlots, setShownSlots] = useState<
    { slot: Slot; key: string; node: HTMLElement }[]
  >([]);
  const [mentions, setMentions] = useState<HTMLElement[]>([]);
  const people = useSeenPeople(conversationId, text);
  const realNames = useContext(RealNamesContext);
  const nameOf = useMemo(() => {
    const names = new Map(
      realNames ? people.map(({ username, name }) => [username, name]) : []
    );
    return (username: string) => names.get(username) || username;
  }, [people, realNames]);
  const servers = useSelector(({ servers }: RootState) => servers);
  const workspaceUrls = useMemo(() => servers.map(({ url }) => url), [servers]);
  const ownWorkspaceUrl = useContext(ConversationWorkspaceContext);

  const answer = useMemo(
    () =>
      prepareAnswer(shownText, {
        people: conversationId ? people : [],
        workspaceUrls,
        ownWorkspaceUrl,
        withImages: Boolean(conversationId),
        nameOf,
      }),
    [shownText, conversationId, people, workspaceUrls, ownWorkspaceUrl, nameOf]
  );

  const interaction = useMemo(
    () => ({
      resolveUserMention: (mention: string) =>
        answer.users.get(mention) ??
        (conversationId && !mention.startsWith('\u0000')
          ? { _id: `@${mention}`, username: nameOf(mention) }
          : undefined),
      onUserMentionClick: ({ _id }: UserMention) =>
        _id.startsWith(SLOT_UID) ? undefined : openCard,
    }),
    [answer, conversationId, nameOf]
  );

  // Each slot's node goes into its empty mention; a node of its own, as the
  // mention is core's and React may reuse it for another one.
  useLayoutEffect(() => {
    const element = body.current;
    if (!element) return undefined;
    const kept = new Map<string, HTMLElement>();
    const slots = answer.slots.map((slot, index) => {
      const key = `${index}\n${JSON.stringify(slot)}`;
      const node = slotNodes.current.get(key) ?? document.createElement('span');
      node.toggleAttribute('data-agent-image', slot.kind === 'image');
      node.toggleAttribute(
        'data-compact',
        slot.kind === 'image' && slot.compact
      );
      kept.set(key, node);
      return { slot, key, node };
    });
    for (const [key, node] of slotNodes.current)
      if (!kept.has(key)) node.remove();
    slotNodes.current = kept;
    const attach = () =>
      slots.forEach(({ node }, index) => {
        const mention = element.querySelector(
          `[data-uid="${SLOT_UID}${index}"]`
        );
        if (mention && node.parentNode !== mention) mention.append(node);
      });
    attach();
    setShownSlots(slots);
    setMentions([...element.querySelectorAll<HTMLElement>(USER_MENTION)]);
    // A mention that core renders again, such as in a revealed spoiler, gets its node back.
    const changes = new MutationObserver(attach);
    changes.observe(element, { childList: true, subtree: true });
    return () => changes.disconnect();
  }, [answer]);

  // Each table box marks the sides that hide more columns, for its edge fade.
  useEffect(() => {
    const element = body.current;
    const scrolls = [
      ...(element?.querySelectorAll<HTMLElement>('[data-agent-table-scroll]') ??
        []),
    ];
    if (!element || scrolls.length === 0) return undefined;
    const markFade = (scroll: HTMLElement) => {
      const start = Math.abs(scroll.scrollLeft);
      scroll.toggleAttribute('data-fade-start', start > 1);
      scroll.toggleAttribute(
        'data-fade-end',
        start + scroll.clientWidth < scroll.scrollWidth - 1
      );
    };
    const resizes = new ResizeObserver((entries) => {
      for (const { target } of entries) markFade(target as HTMLElement);
    });
    for (const scroll of scrolls) resizes.observe(scroll);
    const onScroll = (event: Event) => {
      const target = event.target as HTMLElement;
      if (target.matches?.('[data-agent-table-scroll]')) markFade(target);
    };
    // A scroll event does not bubble, so the capture phase sees each table box.
    element.addEventListener('scroll', onScroll, true);
    return () => {
      resizes.disconnect();
      element.removeEventListener('scroll', onScroll, true);
    };
  }, [answer]);

  const { attachBody: attachCard, userCard } = useUserCard(
    conversationId,
    mentions
  );

  // The body's ref: it keeps the node for the effects above and listens on it.
  const attachBody = useCallback(
    (element: HTMLDivElement) => {
      body.current = element;
      // A native listener, because React does not pass clicks inside the slot
      // portals through this element.
      const openLink = (event: MouseEvent) => {
        // A middle click opens the link here too, not in a new window.
        if (event.type === 'auxclick' && event.button !== 1) return;
        const anchor = (event.target as HTMLElement).closest('a');
        if (!anchor) return;
        event.preventDefault();
        void invoke('agent/open-link', anchor.getAttribute('href') ?? '');
      };
      element.addEventListener('click', openLink);
      element.addEventListener('auxclick', openLink);
      const detachCard = attachCard(element);
      return () => {
        body.current = null;
        element.removeEventListener('click', openLink);
        element.removeEventListener('auxclick', openLink);
        detachCard?.();
      };
    },
    [attachCard]
  );

  return (
    <>
      <Body ref={attachBody} data-agent-answer>
        <MarkupInteractionContext.Provider value={interaction}>
          {answer.tokens.map((block, index) => {
            const markup = (
              <Markup
                tokens={[block] as MessageParser.Root}
                source={shownText}
              />
            );
            const bar = blockBarOf(block, shownText);
            // A code block loads its highlighter once; until then the block shows nothing.
            return (
              <Suspense key={index} fallback={null}>
                {bar ? (
                  <div data-agent-block>
                    <div data-agent-block-bar>
                      <BlockBar {...bar} />
                    </div>
                    {block.type === 'TABLE' ? (
                      <div data-agent-table-scroll>{markup}</div>
                    ) : (
                      markup
                    )}
                  </div>
                ) : (
                  markup
                )}
              </Suspense>
            );
          })}
        </MarkupInteractionContext.Provider>
      </Body>
      {userCard}
      {shownSlots.map(({ slot, key, node }) =>
        createPortal(
          slot.kind === 'chip'
            ? linkChip(t, slot.href, slot.chip)
            : conversationId && (
                <AgentImage
                  conversationId={conversationId}
                  src={slot.src}
                  alt={slot.alt}
                  compact={slot.compact}
                />
              ),
          node,
          key
        )
      )}
    </>
  );
};
