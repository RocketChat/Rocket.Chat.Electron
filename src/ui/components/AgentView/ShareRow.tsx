import { Box, IconButton, TextInput } from '@rocket.chat/fuselage';
import type { ChangeEvent, KeyboardEvent } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentMention } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import { MentionPopup, mentionText, useMentionPopup } from './MentionPopup';

/** Asks which room an answer goes to, and puts it there on a card that the user edits and sends. */
export const ShareRow = ({
  conversationId,
  workspaceUrl,
  text,
  onError,
  onClose,
}: {
  conversationId: string;
  workspaceUrl: string;
  text: string;
  onError: (message: string) => void;
  onClose: (isShared: boolean) => void;
}) => {
  const { t } = useTranslation();
  const row = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [term, setTerm] = useState('');

  useEffect(() => input.current?.focus(), []);

  const share = async (room: AgentMention) => {
    try {
      await invoke('agent/propose-text', conversationId, room.id, text);
      onClose(true);
    } catch {
      onError(t('agent.share.failed', { room: mentionText(room) }));
    }
  };

  // The search of the composer's `#`, where a name has no spaces.
  const query = `#${term.trim().replace(/^#/, '').replace(/\s+/g, '-')}`;
  const rooms = useMentionPopup({
    workspaceUrl,
    text: query,
    caret: query.length,
    onSelect: (room) => void share(room),
  });

  // The list opens under the answer, often below what the conversation shows.
  useLayoutEffect(() => {
    row.current?.scrollIntoView?.({ block: 'nearest' });
  }, [rooms.items]);

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose(false);
      return;
    }
    // Tab leaves the field here: it has no text that a room name completes.
    if (event.key !== 'Tab' && rooms.handleKeyDown(event)) {
      event.preventDefault();
    }
  };

  return (
    <Box
      ref={row}
      display='flex'
      flexDirection='column'
      gap={4}
      marginBlockStart={8}
      role='group'
      aria-label={t('agent.share.action')}
    >
      <Box display='flex' alignItems='center' gap={4}>
        <TextInput
          ref={input}
          value={term}
          placeholder={t('agent.share.search')}
          aria-label={t('agent.share.search')}
          role='combobox'
          aria-autocomplete='list'
          aria-expanded={Boolean(rooms.items?.length)}
          aria-controls={rooms.listboxId}
          aria-activedescendant={rooms.activeId}
          onChange={(event: ChangeEvent<HTMLInputElement>) =>
            setTerm(event.target.value)
          }
          onKeyDown={handleKeyDown}
        />
        <IconButton
          size='small'
          icon='cross'
          title={t('agent.consent.cancel')}
          aria-label={t('agent.consent.cancel')}
          onClick={() => onClose(false)}
        />
      </Box>
      <Box fontScale='c1' color='hint' role='status'>
        {rooms.items?.length === 0
          ? t('agent.share.empty')
          : t('agent.share.hint')}
      </Box>
      {rooms.items?.length !== 0 && (
        <MentionPopup
          workspaceUrl={workspaceUrl}
          kind='room'
          items={rooms.items}
          active={rooms.active}
          listboxId={rooms.listboxId}
          onSelect={(room) => void share(room)}
          onHover={rooms.setActive}
        />
      )}
    </Box>
  );
};
