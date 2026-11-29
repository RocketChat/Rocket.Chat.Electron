import { Box } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';
import { useLayoutEffect, useMemo, useRef } from 'react';

import type { AgentEntry } from '../../../agent/common';
import { ToolGroupRow } from './ToolGroupRow';
import { TranscriptRow } from './TranscriptRow';
import { groupToolRuns } from './transcript';

// Within this distance of the end the view still counts as following the stream.
const FOLLOW_ZONE_PX = 48;

type TranscriptLogProps = {
  conversationId: string | null;
  entries: AgentEntry[];
  respondingRequests: ReadonlySet<string>;
  onRespondToPermission: (requestId: string, optionId: string | null) => void;
  children?: ReactNode;
};

/** Follows a streaming answer until the reader scrolls up, and again once they return to the end. */
export const TranscriptLog = ({
  conversationId,
  entries,
  respondingRequests,
  onRespondToPermission,
  children,
}: TranscriptLogProps) => {
  const scroller = useRef<HTMLDivElement>(null);
  const isFollowing = useRef(true);
  const items = useMemo(() => groupToolRuns(entries), [entries]);

  useLayoutEffect(() => {
    isFollowing.current = true;
  }, [conversationId]);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && isFollowing.current) {
      element.scrollTop = element.scrollHeight;
    }
  }, [conversationId, entries]);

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
        {items.map((item, index) =>
          'tools' in item ? (
            <ToolGroupRow
              key={`group-${item.tools[0].ref ?? index}`}
              tools={item.tools}
            />
          ) : (
            <TranscriptRow
              key={item.entry.ref ?? `row-${index}`}
              entry={item.entry}
              conversationId={conversationId}
              respondingRequests={respondingRequests}
              onRespondToPermission={onRespondToPermission}
            />
          )
        )}
        {children}
      </Box>
    </Box>
  );
};
