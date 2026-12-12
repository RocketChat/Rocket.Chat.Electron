import { Box, Button, ButtonGroup, Icon } from '@rocket.chat/fuselage';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import type { AgentAboutUser, AgentEntry } from '../../../agent/common';
import { MAX_ABOUT_USER_LENGTH } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import type { RootState } from '../../../store/rootReducer';
import { CardTextArea } from './CardTextArea';
import { SourceChips } from './SourceChips';
import { useUnsentEdit } from './useUnsentEdit';

/** A text the agent wrote for "How I work", shown whole: only the user's click saves it. */
export const AboutUserRow = ({
  entry,
  conversationId,
}: {
  entry: AgentEntry;
  conversationId: string | null;
}) => {
  const { t } = useTranslation();
  const about = entry.data as AgentAboutUser;
  const id = entry.ref?.replace('about-user:', '');
  const { text, setText, dropEdit } = useUnsentEdit(
    conversationId,
    entry.ref,
    about.text
  );
  const [hasFailed, setHasFailed] = useState(false);
  const saved = useSelector(
    ({ agentSettings }: RootState) => agentSettings.aboutUser?.trim() ?? ''
  );
  const isSaved = about.status === 'saved' && text.trim() === about.text;

  const save = () => {
    if (!id || !conversationId) return;
    setHasFailed(false);
    invoke('agent/save-about-user', conversationId, id, text)
      .then(() => dropEdit(text))
      .catch(() => setHasFailed(true));
  };

  const note = () => {
    if (isSaved) return t('agent.aboutUser.saved');
    return saved ? t('agent.aboutUser.replaces') : t('agent.aboutUser.hint');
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
      aria-label={t('settings.options.agentAboutUser.title')}
    >
      <Box display='flex' alignItems='center' gap={6} color='hint'>
        <Icon name='user' size='x16' />
        <Box fontScale='c2' color='default'>
          {t('settings.options.agentAboutUser.title')}
        </Box>
      </Box>
      <Box display='flex'>
        <CardTextArea
          value={text}
          maxLength={MAX_ABOUT_USER_LENGTH}
          aria-label={t('settings.options.agentAboutUser.title')}
          onChange={(event) => setText(event.currentTarget.value)}
        />
      </Box>
      {about.sources.length > 0 && (
        <Box display='flex' flexDirection='column' gap={4}>
          <Box fontScale='c2' color='default'>
            {t('agent.aboutUser.sources')}
          </Box>
          <SourceChips sources={about.sources} />
          <Box fontScale='c1' color='hint'>
            {t('agent.aboutUser.sourcesHint')}
          </Box>
        </Box>
      )}
      <Box fontScale='c1' color='hint' role='status'>
        {note()}
      </Box>
      {hasFailed && (
        <Box fontScale='c1' color='danger' role='alert'>
          {t('agent.aboutUser.failed')}
        </Box>
      )}
      {!isSaved && (
        <ButtonGroup>
          <Button
            size='small'
            variant='primary'
            disabled={!text.trim()}
            onClick={save}
          >
            {t('agent.aboutUser.save')}
          </Button>
        </ButtonGroup>
      )}
    </Box>
  );
};
