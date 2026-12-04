import { Box, IconButton } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

type AgentHeaderProps = {
  title: string | undefined;
  isPanelList: boolean;
  isPanelConversation: boolean;
  onOpenList: () => void;
  onNew: () => void;
  actions: ReactNode;
};

export const AgentHeader = ({
  title,
  isPanelList,
  isPanelConversation,
  onOpenList,
  onNew,
  actions,
}: AgentHeaderProps) => {
  const { t } = useTranslation();
  return (
    <Box
      display='flex'
      alignItems='center'
      gap={8}
      paddingInline={16}
      paddingBlock={8}
      borderBlockEndWidth='default'
      borderColor='extra-light'
      color='default'
    >
      {/* In the side panel the list and a conversation take turns, as the thread list and a thread do. */}
      {isPanelConversation && (
        <IconButton
          size='small'
          icon='arrow-back'
          title={t('agent.conversations')}
          aria-label={t('agent.conversations')}
          onClick={onOpenList}
        />
      )}
      <Box fontScale='p2b' flexGrow={1} withTruncatedText>
        {isPanelList
          ? t('agent.conversations')
          : title || t('agent.newConversation')}
      </Box>
      {isPanelConversation && (
        <IconButton
          size='small'
          icon='edit-rounded'
          title={t('agent.newConversation')}
          aria-label={t('agent.newConversation')}
          onClick={onNew}
        />
      )}
      {actions}
    </Box>
  );
};
