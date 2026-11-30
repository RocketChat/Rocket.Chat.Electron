import { Box } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';
import { useLayoutEffect, useMemo, useRef } from 'react';

import type { AgentEntry } from '../../../agent/common';
import { ToolGroupRow } from './ToolGroupRow';
import { TranscriptRow } from './TranscriptRow';
import { WorkRow } from './WorkRow';
import type { TranscriptItem } from './transcript';
import { foldTurns } from './transcript';

// Within this distance of the end the view still counts as following the stream.
const FOLLOW_ZONE_PX = 48;

type TranscriptLogProps = {
  conversationId: string | null;
  entries: AgentEntry[];
  /** The last turn still runs, so its work stays unfolded. */
  isWorking: boolean;
  respondingRequests: ReadonlySet<string>;
  onRespondToPermission: (requestId: string, optionId: string | null) => void;
  onReply: (text: string) => void;
  children?: ReactNode;
};

/** Follows a streaming answer until the reader scrolls up, and again once they return to the end. */
export const TranscriptLog = ({
  conversationId,
  entries,
  isWorking,
  respondingRequests,
  onRespondToPermission,
  onReply,
  children,
}: TranscriptLogProps) => {
  const scroller = useRef<HTMLDivElement>(null);
  const isFollowing = useRef(true);
  const items = useMemo(
    () => foldTurns(entries, isWorking),
    [entries, isWorking]
  );

  useLayoutEffect(() => {
    isFollowing.current = true;
  }, [conversationId]);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && isFollowing.current) {
      element.scrollTop = element.scrollHeight;
    }
  }, [conversationId, entries]);

  const renderItem = (item: TranscriptItem, index: number): ReactNode => {
    if ('work' in item) {
      return (
        <WorkRow key={`work-${index}`} ms={item.ms}>
          {item.work.map(renderItem)}
        </WorkRow>
      );
    }
    if ('tools' in item) {
      return (
        <ToolGroupRow
          key={`group-${item.tools[0].ref ?? index}`}
          tools={item.tools}
        />
      );
    }
    return (
      <TranscriptRow
        key={item.entry.ref ?? `row-${index}`}
        entry={item.entry}
        conversationId={conversationId}
        respondingRequests={respondingRequests}
        onRespondToPermission={onRespondToPermission}
        onReply={onReply}
      />
    );
  };

  const handleScroll = () => {
    const element = scroller.current;
    if (!element) return;
    isFollowing.current =
      element.scrollHeight - element.scrollTop - element.clientHeight <=
      FOLLOW_ZONE_PX;
  };

  return (
    <Box
      ref={scroller}
      onScroll={handleScroll}
      role='log'
      aria-live='polite'
      flexGrow={1}
      style={{ overflowY: 'auto', minHeight: 0 }}
    >
      <Box
        display='flex'
        flexDirection='column'
        gap={12}
        padding={16}
        style={{ maxWidth: 820, marginInline: 'auto' }}
      >
        {items.map(renderItem)}
        {children}
      </Box>
    </Box>
  );
};
