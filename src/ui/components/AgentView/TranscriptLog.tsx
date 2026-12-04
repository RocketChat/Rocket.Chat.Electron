import { Box, Button } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentEntry } from '../../../agent/common';
import { ToolGroupRow } from './ToolGroupRow';
import { TranscriptRow } from './TranscriptRow';
import { WorkRow } from './WorkRow';
import type { TranscriptItem } from './transcript';
import { foldTurns, withViewRooms } from './transcript';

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
  const { t } = useTranslation();
  const scroller = useRef<HTMLDivElement>(null);
  const isFollowing = useRef(true);
  // True while the reader is above the follow zone, so the jump control shows.
  const [isAway, setIsAway] = useState(false);
  const items = useMemo(
    () => foldTurns(withViewRooms(entries), isWorking),
    [entries, isWorking]
  );

  useLayoutEffect(() => {
    isFollowing.current = true;
    setIsAway(false);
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
    const distance =
      element.scrollHeight - element.scrollTop - element.clientHeight;
    isFollowing.current = distance <= FOLLOW_ZONE_PX;
    setIsAway(distance > FOLLOW_ZONE_PX);
  };

  // A click returns the view to the end, and the stream is followed again.
  const jumpToLatest = () => {
    const element = scroller.current;
    if (!element) return;
    isFollowing.current = true;
    setIsAway(false);
    element.scrollTop = element.scrollHeight;
  };

  return (
    <Box
      display='flex'
      flexDirection='column'
      flexGrow={1}
      position='relative'
      style={{ minHeight: 0 }}
    >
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
      {isAway && (
        <Box
          position='absolute'
          style={{
            bottom: 16,
            left: '50%',
            transform: 'translateX(-50%)',
          }}
        >
          <Button
            variant='secondary'
            size='small'
            icon='arrow-down'
            aria-label={t('agent.jumpToLatest')}
            onClick={jumpToLatest}
          >
            {t('agent.jumpToLatest')}
          </Button>
        </Box>
      )}
    </Box>
  );
};
