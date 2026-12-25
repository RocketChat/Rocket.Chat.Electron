import { Box, Button, ButtonGroup, Icon } from '@rocket.chat/fuselage';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import type { AgentEntry } from '../../../agent/common';
import { MAX_NOTE_LENGTH, MAX_NOTES } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import type { RootState } from '../../../store/rootReducer';
import { CardTextArea } from './CardTextArea';
import { useUnsentEdit } from './useUnsentEdit';

/** A note the agent wrote for later conversations: only the user's click saves it. */
export const SavedNoteRow = ({
  entry,
  conversationId,
}: {
  entry: AgentEntry;
  conversationId: string | null;
}) => {
  const { t } = useTranslation();
  const id = entry.ref?.replace('saved-note:', '');
  const { text, setText, dropEdit } = useUnsentEdit(
    conversationId,
    entry.ref,
    entry.text
  );
  const [hasFailed, setHasFailed] = useState(false);
  const isOn = useSelector(
    ({ agentSettings }: RootState) => agentSettings.savedNotes !== false
  );
  // The saved note itself, so a note that the user deleted or changed in Settings can be saved again.
  const saved = useSelector(
    ({ agentSettings }: RootState) =>
      agentSettings.noteList?.find((note) => note.id === id)?.text
  );
  const isSaved = saved === text.trim();

  const save = () => {
    if (!id || !conversationId) return;
    setHasFailed(false);
    invoke('agent/save-note', conversationId, id, text)
      .then(() => dropEdit(text))
      .catch(() => setHasFailed(true));
  };

  const hint = () => {
    if (!isOn) return t('agent.savedNote.off');
    return isSaved ? t('agent.savedNote.saved') : t('agent.savedNote.hint');
  };

  return (
    <Box
      display='flex'
      flexDirection='column'
      gap={8}
      paddingInline={12}
      paddingBlock={8}
      borderWidth='default'
      borderColor='extra-light'
      borderRadius='medium'
      role='group'
      aria-label={t('agent.savedNote.title')}
    >
      <Box display='flex' alignItems='center' gap={6} color='hint'>
        <Icon name='note' size='x16' />
        <Box fontScale='c2' color='default'>
          {t('agent.savedNote.title')}
        </Box>
      </Box>
      <Box display='flex'>
        <CardTextArea
          value={text}
          maxLength={MAX_NOTE_LENGTH}
          aria-label={t('agent.savedNote.title')}
          onChange={(event) => setText(event.currentTarget.value)}
        />
      </Box>
      <Box fontScale='c1' color='hint' role='status'>
        {hint()}
      </Box>
      {hasFailed && (
        <Box fontScale='c1' color='danger' role='alert'>
          {t('agent.savedNote.failed', { max: MAX_NOTES })}
        </Box>
      )}
      {isOn && !isSaved && (
        <ButtonGroup>
          <Button
            size='small'
            variant='primary'
            disabled={!text.trim()}
            onClick={save}
          >
            {t('agent.savedNote.save')}
          </Button>
        </ButtonGroup>
      )}
    </Box>
  );
};
