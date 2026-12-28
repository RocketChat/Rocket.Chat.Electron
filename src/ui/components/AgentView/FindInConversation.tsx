import { Global } from '@emotion/react';
import { Box, Palette } from '@rocket.chat/fuselage';
import { useStableCallback } from '@rocket.chat/fuselage-hooks';
import type { RefObject } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { listen } from '../../../store';
import { MENU_BAR_FIND_IN_PAGE_CLICKED } from '../../actions';
import { FindInPageBar } from '../ServersView/FindInPageBar';
import { findRanges, isFindForAgent, revealRange } from './findInLog';

const ALL = 'agent-find';
const CURRENT = 'agent-find-current';

const highlightStyles = `
  ::highlight(${ALL}) {
    background-color: ${String(Palette.status['status-background-warning'])};
    color: ${String(Palette.text['font-pure-black'])};
  }
  ::highlight(${CURRENT}) {
    background-color: ${String(Palette.badge['badge-background-level-2'])};
    color: ${String(Palette.text['font-pure-white'])};
  }
`;

const isFindShortcut = (event: KeyboardEvent): boolean =>
  (process.platform === 'darwin' ? event.metaKey : event.ctrlKey) &&
  !event.shiftKey &&
  !event.altKey &&
  event.key.toLowerCase() === 'f';

/** The words of a list search that opened a conversation; a new object starts a new find. */
export type FindRequest = { conversationId: string; term: string };

/** The find bar of the open conversation: it counts and marks each match, and brings one into view. */
export const FindInConversation = ({
  scroller,
  request,
  onReveal,
}: {
  scroller: RefObject<HTMLElement | null>;
  request: FindRequest | null;
  /** The log moved to a match. */
  onReveal: () => void;
}) => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [ranges, setRanges] = useState<Range[]>([]);
  const [index, setIndex] = useState(0);
  // Each open takes the focus, also when the bar is open already.
  const [focusRequest, setFocusRequest] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const focusBefore = useRef<Element | null>(null);
  // A new query shows its first match as soon as the conversation has one.
  const isRevealDue = useRef(false);
  const current = Math.min(index, ranges.length - 1);

  const search = (term: string) => {
    setQuery(term);
    setIndex(0);
    isRevealDue.current = true;
  };

  const open = useStableCallback((term?: string) => {
    if (!isOpen) focusBefore.current = document.activeElement;
    setIsOpen(true);
    if (term !== undefined) search(term);
    setFocusRequest((count) => count + 1);
  });

  useEffect(() => {
    if (focusRequest === 0) return;
    input.current?.focus();
    input.current?.select();
  }, [focusRequest]);

  const close = () => {
    setIsOpen(false);
    setQuery('');
    setRanges([]);
    const before = focusBefore.current;
    const target =
      before?.isConnected && before !== document.body
        ? before
        : scroller.current?.closest('[data-agent-panel]');
    (target as HTMLElement | null | undefined)?.focus();
  };

  useEffect(() => {
    if (request) open(request.term);
  }, [request, open]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isFindShortcut(event) || !isFindForAgent()) return;
      // Without this, the menu shortcut opens the find bar of the workspace.
      event.preventDefault();
      open();
    };
    window.addEventListener('keydown', handleKeyDown);
    const unsubscribe = listen(MENU_BAR_FIND_IN_PAGE_CLICKED, () => {
      // The menu acts on the main window, and its action reaches the agent window too.
      if (document.querySelector('[data-agent-panel]') && isFindForAgent())
        open();
    });
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      unsubscribe();
    };
  }, [open]);

  useEffect(() => {
    const log = scroller.current;
    if (!isOpen || !log) return undefined;
    const update = () => setRanges(findRanges(log, query));
    update();
    // A streamed answer, and one that renders late, changes the matches.
    const observer = new MutationObserver(update);
    observer.observe(log, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    return () => observer.disconnect();
  }, [isOpen, query, scroller]);

  const reveal = useStableCallback((range: Range) => {
    if (!scroller.current) return;
    revealRange(range, scroller.current);
    onReveal();
  });

  useLayoutEffect(() => {
    if (ranges.length === 0) return undefined;
    CSS.highlights.set(ALL, new Highlight(...ranges));
    const mark = new Highlight(ranges[current]);
    mark.priority = 1;
    CSS.highlights.set(CURRENT, mark);
    if (isRevealDue.current) {
      isRevealDue.current = false;
      reveal(ranges[current]);
    }
    return () => {
      CSS.highlights.delete(ALL);
      CSS.highlights.delete(CURRENT);
    };
  }, [ranges, current, reveal]);

  const step = (by: 1 | -1) => {
    if (ranges.length === 0) return;
    const next = (current + by + ranges.length) % ranges.length;
    setIndex(next);
    reveal(ranges[next]);
  };

  if (!isOpen) return null;
  return (
    // The bar floats at the top of its box; the box keeps it off the first messages.
    <Box position='relative' flexShrink={0} height={56}>
      <Global styles={highlightStyles} />
      <FindInPageBar
        query={query}
        onQueryChange={search}
        placeholder={t('agent.find.placeholder')}
        activeMatchOrdinal={current + 1}
        matches={ranges.length}
        onNext={() => step(1)}
        onPrevious={() => step(-1)}
        onClose={close}
        inputRef={input}
      />
    </Box>
  );
};
