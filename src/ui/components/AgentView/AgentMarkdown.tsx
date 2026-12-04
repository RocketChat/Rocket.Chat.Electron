import styled from '@emotion/styled';
import { Icon } from '@rocket.chat/fuselage';
import DOMPurify from 'dompurify';
import { Marked } from 'marked';
import { markedHighlight } from 'marked-highlight';
import {
  useCallback,
  useDeferredValue,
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
import { AgentImage } from './AgentImage';
import type { BlockBarProps } from './BlockBar';
import { BlockBar } from './BlockBar';
import { useSeenPeople, useUserCard } from './UserCard';
import { CODE_COLORS, highlightCode } from './codeHighlight';
import { markUserMentions } from './userMentions';
import type { WorkspaceLinkChip } from './workspaceLinks';
import { chipsForAnswerLinks } from './workspaceLinks';

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]);

// The view never loads an image URL itself: each image becomes a slot that `AgentImage` fills.
// Each code block gets the workspace's code style; a known language is colored too.
const marked = new Marked(
  markedHighlight({
    emptyLangClass: 'hljs',
    langPrefix: 'hljs language-',
    highlight: (code, language) => highlightCode(code, language) ?? code,
  }),
  {
    gfm: true,
    breaks: true,
    renderer: {
      image: ({ href, text }) =>
        `<span data-agent-image="${escapeHtml(href)}" data-alt="${escapeHtml(text)}">${escapeHtml(text || href)}</span>`,
      // The message body numbers a list item from its value, as the workspace's messages do.
      list(token) {
        if (!token.ordered) return false;
        const start = typeof token.start === 'number' ? token.start : 1;
        const items = token.items
          .map((item, index) =>
            this.listitem(item).replace('<li>', `<li value="${start + index}">`)
          )
          .join('');
        return `<ol>\n${items}</ol>\n`;
      },
    },
  }
);

// The Markdown source of each table, in document order, for its Copy button.
const tableSources = (text: string) => {
  const sources: string[] = [];
  marked.walkTokens(marked.lexer(text), (token) => {
    if (token.type === 'table') sources.push(token.raw.trim());
  });
  return sources;
};

type BlockSlot = BlockBarProps & { slot: HTMLElement };

const Body = styled.div`
  overflow-wrap: anywhere;
  min-width: 0;

  & > :first-child {
    margin-top: 0;
  }

  & > :last-child {
    margin-bottom: 0;
  }

  & p,
  & pre,
  & ul,
  & ol {
    margin: 0 0 8px;
  }

  /* The message body's markers, with a hanging indent: an answer's items wrap far more than a chat message's. */
  & :is(ul, ol) > li {
    position: relative;
    padding-inline-start: 32px;
  }

  & :is(ul, ol) > li::before {
    position: absolute;
    inset-inline-start: 0;
    width: 26px;
    padding: 0;
    text-align: end;
  }

  & a {
    color: var(--rcx-color-font-info);
  }

  /* A chip reads as a link in the sentence: no fill, and a long one wraps. */
  & a[data-agent-chip] {
    text-decoration: none;
  }

  & a[data-agent-chip]:hover {
    text-decoration: underline;
  }

  & a[data-agent-chip] .rcx-icon {
    vertical-align: text-bottom;
    margin-inline-end: 2px;
  }

  /* A name written without @ keeps the text's look and opens the card like a link. */
  & [data-agent-user]:not(.rcx-message__highlight) {
    cursor: pointer;
  }

  & [data-agent-user]:not(.rcx-message__highlight):hover {
    text-decoration: underline;
  }

  & [data-agent-user]:not(.rcx-message__highlight):focus-visible {
    border-radius: 2px;
    outline: 2px solid var(--rcx-color-stroke-highlight);
  }

  & code {
    font-family: monospace;
    font-size: 90%;
    padding: 1px 4px;
    border-radius: 4px;
    background-color: var(--rcx-color-surface-tint);
  }

  & pre {
    overflow-x: auto;
    padding: 8px;
    border-radius: 4px;
    background-color: var(--rcx-color-surface-tint);
  }

  & pre code {
    padding: 0;
    background: none;
  }

  ${CODE_COLORS}

  & [data-agent-block] {
    margin: 0 0 8px;
    border: 1px solid var(--rcx-color-stroke-extra-light);
    border-radius: 4px;
    overflow: hidden;
  }

  & [data-agent-block-bar] {
    padding: 2px 4px 2px 8px;
    background-color: var(--rcx-color-surface-tint);
    border-bottom: 1px solid var(--rcx-color-stroke-extra-light);
  }

  & [data-agent-block] > pre {
    margin: 0;
    border-radius: 0;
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
  & table {
    width: max-content;
    min-width: 100%;
    border-collapse: collapse;
    overflow-wrap: normal;
  }

  & th,
  & td {
    max-width: 240px;
    padding: 4px 8px;
    border: 1px solid var(--rcx-color-stroke-light);
    text-align: start;
    vertical-align: top;
  }

  & th {
    background-color: var(--rcx-color-surface-tint);
  }

  /* The first column (often a date) leaves room for the others. */
  & [data-agent-table-scroll] tr > :first-child {
    max-width: min(240px, 40cqi);
    border-inline-start: none;
  }

  & [data-agent-table-scroll] tr:first-child > * {
    border-top: none;
  }

  /* Room for the Copy button when the table scrolls to its end. */
  & [data-agent-table-scroll] tr:first-child > :last-child {
    padding-inline-end: 32px;
  }

  & [data-agent-table-scroll] tr > :last-child {
    border-inline-end: none;
  }

  & [data-agent-table-scroll] tr:last-child > * {
    border-bottom: none;
  }

  & [data-agent-gallery] {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  & [data-agent-gallery] > br {
    display: none;
  }
`;

/** Agent text is untrusted: it is sanitized, the main process opens its links, and its images load through the main process. */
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
  // The image slots the HTML showed last, so an unchanged image keeps its node.
  const shownSlots = useRef<HTMLElement[]>([]);
  const [imageSlots, setImageSlots] = useState<HTMLElement[]>([]);
  const [chipSlots, setChipSlots] = useState<
    { slot: HTMLElement; chip: WorkspaceLinkChip }[]
  >([]);
  const [blockSlots, setBlockSlots] = useState<BlockSlot[]>([]);
  const [mentions, setMentions] = useState<HTMLElement[]>([]);
  const people = useSeenPeople(conversationId, text);
  const servers = useSelector(({ servers }: RootState) => servers);
  const workspaceUrls = useMemo(() => servers.map(({ url }) => url), [servers]);

  const html = useMemo(
    () =>
      DOMPurify.sanitize(marked.parse(shownText, { async: false }) as string, {
        USE_PROFILES: { html: true },
        FORBID_TAGS: [
          'img',
          'video',
          'audio',
          'source',
          'picture',
          // A form would navigate the window, which the link handler cannot stop.
          'form',
          'button',
          'input',
          'select',
          'textarea',
          // A style could restyle or cover the window, such as its permission buttons.
          'style',
        ],
        FORBID_ATTR: ['style'],
      }),
    [shownText]
  );

  // The HTML is written here, not through React, so a re-render never replaces
  // the image slots that the portals below render into.
  useLayoutEffect(() => {
    const element = body.current;
    if (!element) return undefined;
    element.innerHTML = html;
    const slots = [
      ...element.querySelectorAll<HTMLElement>('span[data-agent-image]'),
    ];
    // The alt text is only a fallback for a view without a conversation.
    if (conversationId) for (const slot of slots) slot.textContent = '';
    // Images that stand alone together in one paragraph show side by side.
    for (const parent of new Set(slots.map((slot) => slot.parentElement))) {
      const onlyImages = [...(parent?.childNodes ?? [])].every(
        (node) =>
          (node instanceof HTMLElement &&
            (node.matches('span[data-agent-image]') || node.matches('br'))) ||
          (node.nodeType === Node.TEXT_NODE && !node.textContent?.trim())
      );
      if (
        parent &&
        onlyImages &&
        parent.querySelectorAll('span[data-agent-image]').length > 1
      )
        parent.setAttribute('data-agent-gallery', '');
    }
    // Each link into a workspace shows as a chip, like a room mention.
    const anchors = [...element.querySelectorAll<HTMLElement>('a[href]')];
    const anchorChips = chipsForAnswerLinks(
      anchors.map((anchor) => ({
        href: anchor.getAttribute('href') ?? '',
        text: anchor.textContent ?? '',
      })),
      workspaceUrls
    );
    const chips = anchors.flatMap((anchor, index) => {
      const chip = anchorChips[index];
      // Clearing the text would detach the image slot inside the link.
      if (!chip || anchor.querySelector('[data-agent-image]')) return [];
      anchor.textContent = '';
      anchor.title = anchor.getAttribute('href') ?? '';
      anchor.setAttribute('data-agent-chip', '');
      anchor.setAttribute('data-agent-chip-kind', chip.kind);
      return [{ slot: anchor, chip }];
    });
    setChipSlots(chips);
    // Each `@username` opens the person's card, as a name does in the workspace.
    setMentions(conversationId ? markUserMentions(element, people) : []);
    // Each code block and table gets a bar with its language and a Copy button.
    const wrap = (target: HTMLElement) => {
      const block = document.createElement('div');
      block.setAttribute('data-agent-block', '');
      const bar = document.createElement('div');
      bar.setAttribute('data-agent-block-bar', '');
      target.replaceWith(block);
      block.append(bar, target);
      return bar;
    };
    const codeBlocks = [...element.querySelectorAll('pre')].map((pre) => {
      const code = pre.querySelector('code');
      return {
        slot: wrap(pre),
        label: /language-(\S+)/.exec(code?.className ?? '')?.[1] ?? '',
        copyText: (code ?? pre).textContent ?? '',
      };
    });
    const tables = [...element.querySelectorAll('table')];
    const sources = tableSources(shownText);
    const tableBlocks = tables.map((table, index) => {
      const scroll = document.createElement('div');
      scroll.setAttribute('data-agent-table-scroll', '');
      table.replaceWith(scroll);
      scroll.append(table);
      return {
        slot: wrap(scroll),
        label: '',
        // shortcut: a raw HTML table makes the counts differ, then no table gets a Copy; build Markdown from the cells if that happens.
        copyText: sources.length === tables.length ? sources[index] : undefined,
      };
    });
    setBlockSlots([...codeBlocks, ...tableBlocks]);
    // An image the last chunk showed keeps its node, so its load, approval and viewer stay.
    // This runs last, as the steps above must not touch the content the image draws.
    const kept = slots.map((slot, index) => {
      const shown = shownSlots.current[index];
      if (
        !shown ||
        shown === slot ||
        shown.dataset.agentImage !== slot.dataset.agentImage ||
        shown.dataset.alt !== slot.dataset.alt
      )
        return slot;
      slot.replaceWith(shown);
      return shown;
    });
    shownSlots.current = kept;
    setImageSlots(kept);
    // Each table box marks the sides that hide more columns, for its edge fade.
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
    for (const { slot } of tableBlocks)
      resizes.observe(slot.nextElementSibling as HTMLElement);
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
  }, [html, shownText, conversationId, workspaceUrls, people]);

  // The icon names the kind, so a room label drops its own # or @.
  const chipLabel = ({ kind, room: name, label, live }: WorkspaceLinkChip) => {
    const room = live ? t('agent.view.live') : name;
    if (kind === 'room' && (label ?? room))
      return (label ?? room ?? '').replace(/^[#@]/, '');
    if (label) return label;
    if (!room) return t(`agent.linkChip.direct.${kind}`);
    return t(`agent.linkChip.${kind}`, { room });
  };

  const chipIcon = ({ kind, room, live }: WorkspaceLinkChip) => {
    if (kind !== 'room') return kind;
    if (live) return 'headset';
    return room?.startsWith('#') ? 'hashtag' : 'at';
  };

  const { attachBody: attachCard, userCard } = useUserCard(
    conversationId,
    mentions
  );

  // The body's ref: it keeps the node for the effects above and listens on it.
  const attachBody = useCallback(
    (element: HTMLDivElement) => {
      body.current = element;
      // A native listener, because React does not pass clicks inside the image
      // portals through this element.
      const openLink = (event: MouseEvent) => {
        const anchor = (event.target as HTMLElement).closest('a');
        if (!anchor) return;
        event.preventDefault();
        void invoke('agent/open-link', anchor.getAttribute('href') ?? '');
      };
      element.addEventListener('click', openLink);
      const detachCard = attachCard(element);
      return () => {
        body.current = null;
        element.removeEventListener('click', openLink);
        detachCard?.();
      };
    },
    [attachCard]
  );

  return (
    <>
      <Body ref={attachBody} data-agent-answer />
      {userCard}
      {conversationId &&
        imageSlots.map((slot, index) =>
          createPortal(
            <AgentImage
              conversationId={conversationId}
              src={slot.dataset.agentImage ?? ''}
              alt={slot.dataset.alt ?? ''}
              compact={
                slot.parentElement?.hasAttribute('data-agent-gallery') ?? false
              }
            />,
            slot,
            `${conversationId}:${index}:${slot.dataset.agentImage}`
          )
        )}
      {blockSlots.map(({ slot, ...bar }, index) =>
        createPortal(<BlockBar {...bar} />, slot, `block:${index}`)
      )}
      {chipSlots.map(({ slot, chip }, index) =>
        createPortal(
          <>
            <Icon name={chipIcon(chip)} size='x16' />
            {chipLabel(chip)}
          </>,
          slot,
          `chip:${index}`
        )
      )}
    </>
  );
};
