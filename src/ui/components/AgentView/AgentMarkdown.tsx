import styled from '@emotion/styled';
import DOMPurify from 'dompurify';
import { shell } from 'electron';
import { Marked } from 'marked';
import type { MouseEvent } from 'react';
import { useMemo } from 'react';

// Loading an image would send its URL, which chat content can make the agent fill
// with private text, so an image shows as a link the user must click.
const marked = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    image: ({ href, text }) =>
      `<a href="${encodeURI(href)}">${text || href}</a>`,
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

  & blockquote {
    padding-inline-start: 8px;
    border-inline-start: 3px solid var(--rcx-color-stroke-light);
    color: var(--rcx-color-font-hint);
  }
`;

const OPENABLE = ['http:', 'https:', 'mailto:'];

/** Agent text is untrusted: it is sanitized, and its links open in the browser. */
export const AgentMarkdown = ({ text }: { text: string }) => {
  const html = useMemo(
    () =>
      DOMPurify.sanitize(marked.parse(text, { async: false }) as string, {
        USE_PROFILES: { html: true },
        FORBID_TAGS: ['img', 'video', 'audio', 'source', 'picture'],
      }),
    [text]
  );

  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    const anchor = (event.target as HTMLElement).closest('a');
    if (!anchor) return;
    event.preventDefault();
    try {
      const url = new URL(anchor.getAttribute('href') ?? '');
      if (OPENABLE.includes(url.protocol)) void shell.openExternal(url.href);
    } catch {
      // Not a URL: nothing to open.
    }
  };

  return (
    <Body onClick={handleClick} dangerouslySetInnerHTML={{ __html: html }} />
  );
};
