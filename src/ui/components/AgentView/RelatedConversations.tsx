import { Box, Button } from '@rocket.chat/fuselage';
import { useContext } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentConversation } from '../../../agent/common';
import { chatListTime } from '../../utils/chatListTime';
import { Hour12Context } from './useAccountUser';

const MAX_SHOWN = 3;

/** The latest conversations that started in the open room or thread, so the user can go on with one. */
export const RelatedConversations = ({
  conversations,
  link,
  onSelect,
}: {
  conversations: AgentConversation[];
  /** The link of the open room or thread; undefined while neither goes with the message. */
  link: string | undefined;
  onSelect: (id: string) => void;
}) => {
  const { t, i18n } = useTranslation();
  const hour12 = useContext(Hour12Context);
  const related = conversations
    .filter(({ place }) => !!link && place?.link === link)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_SHOWN);
  if (related.length === 0) return null;
  return (
    <Box
      role='group'
      aria-label={t('agent.empty.continue')}
      display='flex'
      flexDirection='column'
      gap={8}
      width='full'
      maxWidth={360}
      marginBlockStart={16}
    >
      <Box fontScale='c2' color='hint'>
        {t('agent.empty.continue')}
      </Box>
      {related.map(({ id, title, updatedAt }) => (
        <Button
          key={id}
          size='small'
          title={title}
          onClick={() => onSelect(id)}
        >
          <Box is='span' display='flex' justifyContent='space-between' gap={8}>
            <Box is='span' withTruncatedText>
              {title || t('agent.newConversation')}
            </Box>
            <Box is='span' flexShrink={0} color='hint'>
              {chatListTime(updatedAt, i18n.language, hour12)}
            </Box>
          </Box>
        </Button>
      ))}
    </Box>
  );
};
