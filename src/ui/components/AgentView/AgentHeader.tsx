import {
  ContextualbarAction,
  ContextualbarActions,
  ContextualbarHeader,
  ContextualbarIcon,
  ContextualbarTitle,
} from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

type AgentHeaderProps = {
  title: string | undefined;
  /** The panel's list shows the To-do tab, which then names the header. */
  isTodoList?: boolean;
  isPanelList: boolean;
  isPanelConversation: boolean;
  onOpenList: () => void;
  onNew: () => void;
  actions: ReactNode;
};

/** The header of a contextual bar, as the workspace's thread list and thread have. */
export const AgentHeader = ({
  title,
  isTodoList = false,
  isPanelList,
  isPanelConversation,
  onOpenList,
  onNew,
  actions,
}: AgentHeaderProps) => {
  const { t } = useTranslation();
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
        <ContextualbarIcon name='stars' />
      )}
      <ContextualbarTitle>
        {isPanelList
          ? t(isTodoList ? 'todos.title' : 'agent.conversations')
          : title || t('agent.newConversation')}
      </ContextualbarTitle>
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
