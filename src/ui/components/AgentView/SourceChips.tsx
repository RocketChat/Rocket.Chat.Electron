import { Box, Chip } from '@rocket.chat/fuselage';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import type { AgentSource } from '../../../agent/common';
import { findWorkspaceOf } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import type { RootState } from '../../../store/rootReducer';

/** The rooms that the agent read, each with the number of messages it got; a click opens the room. */
export const SourceChips = ({ sources }: { sources: AgentSource[] }) => {
  const { t } = useTranslation();
  const servers = useSelector(({ servers }: RootState) => servers);
  const [labels, setLabels] = useState<Record<string, string>>({});
  const unnamed = sources
    .filter(({ name }) => !name)
    .map(({ link }) => link)
    .join('\n');
  const workspaceUrls = servers.map(({ url }) => url).join('\n');

  // Only the workspace knows the name of a direct message.
  useEffect(() => {
    for (const link of unnamed.split('\n').filter(Boolean)) {
      const workspaceUrl = findWorkspaceOf(
        new URL(link),
        workspaceUrls.split('\n')
      );
      if (!workspaceUrl) continue;
      invoke('agent/view-label', workspaceUrl, link)
        .then(
          (label) =>
            label && setLabels((current) => ({ ...current, [link]: label }))
        )
        .catch(() => undefined);
    }
  }, [unnamed, workspaceUrls]);

  const nameOf = ({ link, name }: AgentSource) => {
    if (name) return `#${name}`;
    return (
      labels[link] ??
      t(link.includes('/live/') ? 'agent.view.live' : 'agent.view.direct')
    );
  };

  return (
    <Box display='flex' flexWrap='wrap' gap={4}>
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
  );
};
