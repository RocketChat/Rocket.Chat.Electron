import {
  Box,
  ContextualbarAction,
  ContextualbarActions,
  ContextualbarHeader,
  ContextualbarIcon,
  ContextualbarTitle,
} from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { useIsTodoListEnabled } from '../../../todos/ui/useTodos';

type AgentHeaderProps = {
  title: string | undefined;
  /** In the side panel's list, the tabs take the place of the title. */
  tabs?: ReactNode;
  isPanelList: boolean;
  isPanelConversation: boolean;
  onOpenList: () => void;
  onNew: () => void;
  actions: ReactNode;
};

/** The header of a contextual bar, as the workspace's thread list and thread have. */
export const AgentHeader = ({
  title,
  tabs,
  isPanelList,
  isPanelConversation,
  onOpenList,
  onNew,
  actions,
}: AgentHeaderProps) => {
  const { t } = useTranslation();
  // With the To-do list off, the conversations are the only list, so it has no tabs.
  const hasTabs = useIsTodoListEnabled() && !!tabs;
  return (
    <ContextualbarHeader>
      {/* In the side panel the list and a conversation take turns, as the thread list and a thread do. */}
      {isPanelConversation ? (
        <ContextualbarAction
          name='arrow-back'
          title={t('agent.conversations')}
          aria-label={t('agent.conversations')}
          onClick={onOpenList}
        />
      ) : (
        // In the side panel's list the tabs need the room of the icon.
        !(isPanelList && hasTabs) && <ContextualbarIcon name='stars' />
      )}
      {isPanelList && hasTabs ? (
        <Box flexGrow={1} minWidth={0} alignSelf='flex-end'>
          {tabs}
        </Box>
      ) : (
        <ContextualbarTitle>
          {isPanelList
            ? t('agent.conversations')
            : title || t('agent.newConversation')}
        </ContextualbarTitle>
      )}
      <ContextualbarActions>
        {isPanelConversation && (
          <ContextualbarAction
            name='edit-rounded'
            title={t('agent.newConversation')}
            aria-label={t('agent.newConversation')}
            onClick={onNew}
          />
        )}
        {actions}
      </ContextualbarActions>
    </ContextualbarHeader>
  );
};
