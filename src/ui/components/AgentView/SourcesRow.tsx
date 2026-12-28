import { Box, Icon } from '@rocket.chat/fuselage';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentEntry, AgentSource } from '../../../agent/common';
import { SourceChips } from './SourceChips';
import { Details } from './styles';

/** The rooms that an answer comes from, closed until the reader asks for them. */
export const SourcesRow = ({ entry }: { entry: AgentEntry }) => {
  const { t } = useTranslation();
  const { sources } = entry.data as { sources: AgentSource[] };
  // The names of direct messages are asked from the workspace, so only when the list opens.
  const [hasOpened, setHasOpened] = useState(false);

  return (
    <Details onToggle={() => setHasOpened(true)}>
      <summary>
        <Icon name='book' size='x16' />
        <Box fontScale='c1'>
          {t('agent.sources.title', { count: sources.length })}
        </Box>
        <Icon name='chevron-down' size='x16' data-chevron />
      </summary>
      <Box paddingBlock={4}>
        {hasOpened && <SourceChips sources={sources} />}
      </Box>
    </Details>
  );
};
