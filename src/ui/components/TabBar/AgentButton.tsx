import { IconButton } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import { dispatch } from '../../../store';
import type { RootState } from '../../../store/rootReducer';
import { asksForAttention } from '../../../todos/common';
import { useIsTodoListEnabled, useTodos } from '../../../todos/ui/useTodos';
import { SIDE_BAR_AGENT_BUTTON_CLICKED } from '../../actions';
import { selectIsDeveloperModeEnabled } from '../../selectors';
import { AgentActivityGlyph } from '../AgentView/AgentActivityGlyph';
import { useServers } from '../hooks/useServers';
import {
  AgentButtonBadge,
  AgentButtonBox,
  AgentButtonWrapper,
  NeutralTabBadge,
  UnreadDot,
} from './styles';

type AgentButtonProps = {
  /** Fits the low top bar of the sidebar and hidden layouts. */
  tiny?: boolean;
};

/** Opens the agent panel and shows whether an agent works, waits or has an unread answer. */
export const AgentButton = ({ tiny = false }: AgentButtonProps) => {
  const { t } = useTranslation();
  const servers = useServers();

  const isDeveloperModeEnabled = useSelector(selectIsDeveloperModeEnabled);
  const isAgentPanelOpen = useSelector(
    ({ isAgentPanelOpen }: RootState) => isAgentPanelOpen
  );
  const agentActivity = useSelector(
    ({ agentActivity }: RootState) => agentActivity
  );
  const isTodoListEnabled = useIsTodoListEnabled();
  const todos = useTodos(isDeveloperModeEnabled && isTodoListEnabled);

  if (!isDeveloperModeEnabled) {
    return null;
  }

  const openTodoCount = todos.filter(asksForAttention).length;
  // Over 99 items the count reads 99+, as the tab mention badges do.
  const todoBadge = ((): ReactNode => {
    if (openTodoCount === 0) {
      return null;
    }
    // The 16px icon of the tiny button leaves no room for a number, so it gets the dot.
    if (tiny) {
      return <UnreadDot />;
    }
    return (
      <NeutralTabBadge>
        {openTodoCount > 99 ? '99+' : openTodoCount}
      </NeutralTabBadge>
    );
  })();

  // A removed workspace hides its conversations, so it hides their marks too.
  const agentStates = Object.values(agentActivity)
    .filter(({ workspaceUrl }) =>
      servers.some(({ url }) => url === workspaceUrl)
    )
    .map(({ state }) => state);
  const isAgentWorking = agentStates.includes('working');
  const isAgentWaiting = agentStates.includes('waiting');
  const hasAgentUnread = agentStates.includes('unread');
  const agentLabel = [
    t('agent.title'),
    ...(isAgentWaiting ? [t('agent.activity.waiting')] : []),
    ...(isAgentWorking ? [t('agent.activity.working')] : []),
    ...(hasAgentUnread ? [t('agent.activity.unread')] : []),
    ...(openTodoCount > 0
      ? [t('todos.tabWithCount', { count: openTodoCount })]
      : []),
  ];

  return (
    <AgentButtonWrapper
      data-active={isAgentWorking || isAgentWaiting || hasAgentUnread}
    >
      <AgentButtonBox>
        <IconButton
          size={tiny ? 'tiny' : 'medium'}
          icon={
            <AgentActivityGlyph
              size={tiny ? 'x16' : 'x24'}
              working={isAgentWorking}
              waiting={isAgentWaiting}
              unread={hasAgentUnread}
            />
          }
          pressed={isAgentPanelOpen}
          aria-pressed={isAgentPanelOpen}
          title={agentLabel.join('\n')}
          aria-label={agentLabel.join(', ')}
          onClick={() => dispatch({ type: SIDE_BAR_AGENT_BUTTON_CLICKED })}
        />
        {todoBadge && (
          <AgentButtonBadge aria-hidden='true'>{todoBadge}</AgentButtonBadge>
        )}
      </AgentButtonBox>
    </AgentButtonWrapper>
  );
};
