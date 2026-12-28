import { Button } from '@rocket.chat/fuselage';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import { invoke } from '../../ipc/renderer';
import type { RootState } from '../../store/rootReducer';
import { AgentMemoryItem } from './AgentMemoryItem';

const key = 'settings.options.agentMemories';

/** The number of conversations on this computer that an agent can search, or null while it is not known. */
const useSearchableConversations = () => {
  const servers = useSelector(({ servers }: RootState) => servers);
  const urls = servers.map(({ url }) => url).join('\n');
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    let current = true;
    const load = () => {
      Promise.all(
        urls
          .split('\n')
          .filter(Boolean)
          .map((url) => invoke('agent/list-conversations', url))
      ).then(
        (lists) =>
          current &&
          setCount(lists.flat().filter(({ keptOut }) => !keptOut).length),
        () => current && setCount(null)
      );
    };
    load();
    // The user marks and deletes conversations in another window.
    window.addEventListener('focus', load);
    return () => {
      current = false;
      window.removeEventListener('focus', load);
    };
  }, [urls]);

  return count;
};

/** The past conversations that the agent can search, while their search is on. */
export const AgentPastConversationsItem = ({
  onTurnOff,
}: {
  onTurnOff: () => void;
}) => {
  const { t } = useTranslation();
  const count = useSearchableConversations();

  return (
    <AgentMemoryItem
      title={t(`${key}.pastConversations`)}
      details={[
        count !== null && t(`${key}.conversationCount`, { count }),
        t(`${key}.ownWorkspaceOnly`),
      ]}
      action={
        <Button
          variant='secondary'
          size='small'
          aria-label={t(`${key}.turnOffPastConversations`)}
          onClick={onTurnOff}
        >
          {t(`${key}.turnOff`)}
        </Button>
      }
    />
  );
};
