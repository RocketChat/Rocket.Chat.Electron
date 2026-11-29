import styled from '@emotion/styled';
import { MessageHighlight } from '@rocket.chat/fuselage';
import DOMPurify from 'dompurify';
import { Marked } from 'marked';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import { invoke } from '../../../ipc/renderer';
import type { RootState } from '../../../store/rootReducer';
import { AgentImage } from './AgentImage';
import type { WorkspaceLinkChip } from './workspaceLinks';
import { chipForWorkspaceLink } from './workspaceLinks';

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
const marked = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    image: ({ href, text }) =>
      `<span data-agent-image="${escapeHtml(href)}" data-alt="${escapeHtml(text)}">${escapeHtml(text || href)}</span>`,
  },
});

const Body = styled.div`
  overflow-wrap: anywhere;

  & > :first-child {
    margin-top: 0;
  }

  & > :last-child {
    margin-bottom: 0;
  }

  & p,
  & ul,
  & ol,
  & pre,
  & blockquote {
    margin: 0 0 8px;
  }

  & ul,
  & ol {
    padding-inline-start: 20px;
  }

  & a {
    color: var(--rcx-color-font-info);
  }

  & a[data-agent-chip] {
    text-decoration: none;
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

  & [data-agent-gallery] {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  & [data-agent-gallery] > br {
    display: none;
  }

  & blockquote {
    padding-inline-start: 8px;
    border-inline-start: 3px solid var(--rcx-color-stroke-light);
    color: var(--rcx-color-font-hint);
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
  const body = useRef<HTMLDivElement>(null);
  const [imageSlots, setImageSlots] = useState<HTMLElement[]>([]);
  const [chipSlots, setChipSlots] = useState<
    { slot: HTMLElement; chip: WorkspaceLinkChip }[]
  >([]);
  const servers = useSelector(({ servers }: RootState) => servers);
  const workspaceUrls = useMemo(() => servers.map(({ url }) => url), [servers]);

  const html = useMemo(
    () =>
      DOMPurify.sanitize(marked.parse(text, { async: false }) as string, {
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
        ],
      }),
    [text]
  );

  // The HTML is written here, not through React, so a re-render never replaces
  // the image slots that the portals below render into.
  useLayoutEffect(() => {
    const element = body.current;
    if (!element) return;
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
    setImageSlots(slots);
    // A bare link into a workspace shows the room it opens, like a room mention.
    const chips = [...element.querySelectorAll<HTMLElement>('a[href]')].flatMap(
      (anchor) => {
        const href = anchor.getAttribute('href') ?? '';
        const chip =
          anchor.textContent?.trim() === href
            ? chipForWorkspaceLink(href, workspaceUrls)
            : undefined;
        if (!chip) return [];
        anchor.textContent = '';
        anchor.title = href;
        anchor.setAttribute('data-agent-chip', '');
        return [{ slot: anchor, chip }];
      }
    );
    setChipSlots(chips);
  }, [html, conversationId, workspaceUrls]);

  const chipLabel = ({ kind, room }: WorkspaceLinkChip) => {
    if (!room) return t(`agent.linkChip.direct.${kind}`);
    return kind === 'room' ? room : t(`agent.linkChip.${kind}`, { room });
  };

  // A native listener, because React does not pass clicks inside the image
  // portals through this element.
  useEffect(() => {
    const element = body.current;
    if (!element) return undefined;
    const openLink = (event: MouseEvent) => {
      const anchor = (event.target as HTMLElement).closest('a');
      if (!anchor) return;
      event.preventDefault();
      void invoke('agent/open-link', anchor.getAttribute('href') ?? '');
    };
    element.addEventListener('click', openLink);
    return () => element.removeEventListener('click', openLink);
  }, []);

  return (
    <>
      <Body ref={body} data-agent-answer />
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
            `${index}:${slot.dataset.agentImage}`
          )
        )}
      {chipSlots.map(({ slot, chip }, index) =>
        createPortal(
          <MessageHighlight variant='link' clickable>
            {chipLabel(chip)}
          </MessageHighlight>,
          slot,
          `chip:${index}`
        )
      )}
    </>
  );
};
