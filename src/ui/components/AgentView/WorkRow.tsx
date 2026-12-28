import { Box, Icon } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Details } from './styles';
import { formatToolDuration } from './toolLabel';

/** A finished turn's work as one closed row, "Worked for 12 s", that opens to show each step. */
export const WorkRow = ({
  ms,
  failed,
  children,
}: {
  ms: number;
  /** How many of the steps failed before the agent found its answer. */
  failed: number;
  children: ReactNode;
}) => {
  const { t, i18n } = useTranslation();
  return (
    <Details data-turn-work>
      <summary>
        <Icon name='clock' size='x16' />
        <Box fontScale='c1' withTruncatedText>
          {t('agent.tool.workedFor', {
            duration: formatToolDuration(ms, i18n.language),
          })}
          {failed > 0 && ` · ${t('agent.tool.failedSteps', { count: failed })}`}
        </Box>
        <Icon name='chevron-down' size='x16' data-chevron />
      </summary>
      <Box
        display='flex'
        flexDirection='column'
        gap={8}
        marginBlockStart={4}
        paddingInlineStart={22}
      >
        {children}
      </Box>
    </Details>
  );
};
