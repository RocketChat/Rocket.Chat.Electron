import { Box, Chip, Icon } from '@rocket.chat/fuselage';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import type { AgentEntry, AgentSource } from '../../../agent/common';
import { findWorkspaceOf } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import type { RootState } from '../../../store/rootReducer';
import { Details } from './styles';

/** The rooms that an answer comes from, closed until the reader asks for them. */
export const SourcesRow = ({ entry }: { entry: AgentEntry }) => {
  const { t } = useTranslation();
  const { sources } = entry.data as { sources: AgentSource[] };
  const servers = useSelector(({ servers }: RootState) => servers);
  const [labels, setLabels] = useState<Record<string, string>>({});
  const hasOpened = useRef(false);

  // Only the workspace knows the name of a direct message, so it is asked when the list opens.
  const nameDirectMessages = () => {
    if (hasOpened.current) return;
    hasOpened.current = true;
    for (const { link, name } of sources) {
      const workspaceUrl = findWorkspaceOf(
        new URL(link),
        servers.map(({ url }) => url)
      );
      if (name || !workspaceUrl) continue;
      invoke('agent/view-label', workspaceUrl, link)
        .then(
          (label) =>
            label && setLabels((current) => ({ ...current, [link]: label }))
        )
        .catch(() => undefined);
    }
  };

  const nameOf = ({ link, name }: AgentSource) => {
    if (name) return `#${name}`;
    return (
      labels[link] ??
      t(link.includes('/live/') ? 'agent.view.live' : 'agent.view.direct')
    );
  };

  return (
    <Details onToggle={nameDirectMessages}>
      <summary>
        <Icon name='book' size='x16' />
        <Box fontScale='c1'>
          {t('agent.sources.title', { count: sources.length })}
        </Box>
        <Icon name='chevron-down' size='x16' data-chevron />
      </summary>
      <Box display='flex' flexWrap='wrap' gap={4} paddingBlock={4}>
        {sources.map((source) => (
          <Chip
            key={source.link}
            title={source.link}
            renderDismissSymbol={() => null}
            onClick={() => void invoke('agent/open-link', source.link)}
          >
            {t('agent.sources.room', {
              room: nameOf(source),
              count: source.messages,
            })}
          </Chip>
        ))}
      </Box>
    </Details>
  );
};
