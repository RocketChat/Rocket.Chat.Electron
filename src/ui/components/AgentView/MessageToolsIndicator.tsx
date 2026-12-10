import { Box, Icon } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

import type { AgentMessageTools, AgentProvider } from '../../../agent/common';
import { ASKS_BEFORE_TOOLS } from '../../../agent/common';

type MessageToolsIndicatorProps = {
  provider: AgentProvider;
  messageTools: AgentMessageTools;
};

/** Shows the most the agent can do in rooms in this conversation: send counts above drafts. */
export const MessageToolsIndicator = ({
  provider,
  messageTools,
}: MessageToolsIndicatorProps) => {
  const { t } = useTranslation();
  const level =
    (messageTools.send &&
      ASKS_BEFORE_TOOLS.includes(provider) && {
        icon: 'message' as const,
        tone: 'danger' as const,
        label: t('agent.runtimeMode.messages.send.label'),
      }) ||
    (messageTools.draft && {
      icon: 'pencil' as const,
      tone: 'info' as const,
      label: t('agent.runtimeMode.messages.draft.label'),
    });
  if (!level) return null;
  return (
    <Box
      is='span'
      display='flex'
      flexShrink={0}
      color={`font-${level.tone}`}
      role='img'
      aria-label={level.label}
      title={level.label}
    >
      <Icon name={level.icon} size='x16' aria-hidden />
    </Box>
  );
};
