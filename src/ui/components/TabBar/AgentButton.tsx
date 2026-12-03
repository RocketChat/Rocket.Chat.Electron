import { IconButton } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import { dispatch } from '../../../store';
import type { RootState } from '../../../store/rootReducer';
import { SIDE_BAR_AGENT_BUTTON_CLICKED } from '../../actions';
import { AgentActivityGlyph } from '../AgentView/AgentActivityGlyph';
import { useServers } from '../hooks/useServers';
import { AgentButtonWrapper } from './styles';

type AgentButtonProps = {
  /** Fits the low top bar of the sidebar and hidden layouts. */
  tiny?: boolean;
};

/** Opens the agent panel and shows whether an agent works, waits or has an unread answer. */
export const AgentButton = ({ tiny = false }: AgentButtonProps) => {
  const { t } = useTranslation();
  const servers = useServers();

  const isDeveloperModeEnabled = useSelector(
    ({ isDeveloperModeEnabled }: RootState) => isDeveloperModeEnabled
  );
  const isAgentPanelOpen = useSelector(
    ({ isAgentPanelOpen }: RootState) => isAgentPanelOpen
  );
  const agentActivity = useSelector(
    ({ agentActivity }: RootState) => agentActivity
  );

  if (!isDeveloperModeEnabled) {
    return null;
  }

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
  ];

  return (
    <AgentButtonWrapper
      data-active={isAgentWorking || isAgentWaiting || hasAgentUnread}
    >
      <IconButton
        {...(tiny ? { tiny: true } : { medium: true })}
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
    </AgentButtonWrapper>
  );
};
