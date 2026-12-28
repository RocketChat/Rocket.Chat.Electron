import { Box, Icon } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

import type { AgentEntry } from '../../../agent/common';
import { Details } from './styles';

export const ThoughtRow = ({ entry }: { entry: AgentEntry }) => {
  const { t } = useTranslation();
  return (
    <Details>
      <summary>
        <Icon name='lamp-bulb' size='x16' />
        <Box fontScale='c1'>{t('agent.thinking')}</Box>
      </summary>
      <pre>{entry.text}</pre>
    </Details>
  );
};
