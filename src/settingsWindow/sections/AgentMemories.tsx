import { Box, Button, IconButton } from '@rocket.chat/fuselage';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentSavedNote } from '../../agent/common';
import { AgentMemoryItem } from './AgentMemoryItem';
import { AgentPastConversationsItem } from './AgentPastConversationsItem';
import { AgentSavedNotes } from './AgentSavedNotes';
import { UNDO_DELETE_MS } from './undoDelete';

const key = 'settings.options.agentMemories';

type SavedText = { text: string; savedAt: number | undefined };

/** What the agent keeps about the user from one conversation to the next, each with a way to stop it. */
export const AgentMemories = ({
  aboutUser = '',
  savedAt,
  pastConversations,
  notes,
  onChangeAboutUser,
  onTurnOffPastConversations,
  onChangeNotes,
}: {
  aboutUser: string | undefined;
  savedAt: number | undefined;
  pastConversations: boolean;
  /** Undefined while saved notes are off. */
  notes: AgentSavedNote[] | undefined;
  onChangeAboutUser: (saved: SavedText) => void;
  onTurnOffPastConversations: () => void;
  onChangeNotes: (notes: AgentSavedNote[]) => void;
}) => {
  const { t, i18n } = useTranslation();
  const [deleted, setDeleted] = useState<SavedText | null>(null);
  const hasAboutUser = aboutUser.trim() !== '';

  useEffect(() => {
    if (!deleted) return;
    const timer = setTimeout(() => setDeleted(null), UNDO_DELETE_MS);
    return () => clearTimeout(timer);
  }, [deleted]);

  return (
    <Box display='flex' flexDirection='column' gap={8} marginBlockStart={8}>
      {!hasAboutUser && deleted && (
        <Box display='flex' alignItems='center' gap={8} role='status'>
          <Box fontScale='c1' color='hint' flexGrow={1}>
            {t(`${key}.deleted`)}
          </Box>
          <Button
            variant='secondary'
            size='small'
            onClick={() => {
              onChangeAboutUser(deleted);
              setDeleted(null);
            }}
          >
            {t(`${key}.undo`)}
          </Button>
        </Box>
      )}
      {!hasAboutUser && !pastConversations && !notes?.length && (
        <Box fontScale='c1' color='hint'>
          {t(`${key}.empty`)}
        </Box>
      )}
      {(hasAboutUser || pastConversations) && (
        <Box is='ul' display='flex' flexDirection='column' gap={12}>
          {hasAboutUser && (
            <AgentMemoryItem
              title={t(`${key}.aboutUser`)}
              details={[
                aboutUser.trim(),
                savedAt !== undefined &&
                  t(`${key}.savedAt`, {
                    date: new Intl.DateTimeFormat(i18n.language, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    }).format(savedAt),
                  }),
              ]}
              action={
                <IconButton
                  icon='trash'
                  size='small'
                  title={t(`${key}.delete`)}
                  aria-label={t(`${key}.delete`)}
                  onClick={() => {
                    setDeleted({ text: aboutUser, savedAt });
                    onChangeAboutUser({ text: '', savedAt: undefined });
                  }}
                />
              }
            />
          )}
          {pastConversations && (
            <AgentPastConversationsItem
              onTurnOff={onTurnOffPastConversations}
            />
          )}
        </Box>
      )}
      {notes && <AgentSavedNotes notes={notes} onChange={onChangeNotes} />}
    </Box>
  );
};
