import {
  Box,
  Button,
  IconButton,
  PasswordInput,
  TextInput,
  ToggleSwitch,
} from '@rocket.chat/fuselage';
import type { ChangeEvent } from 'react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentMcpServer } from '../../agent/common';
import { invoke } from '../../ipc/renderer';

const key = 'settings.options.agentMcpServers';

/** The user's own MCP servers, each with a switch and Delete, and a form that adds one. */
export const AgentMcpServers = ({
  servers,
  onChange,
}: {
  servers: AgentMcpServer[];
  onChange: (servers: AgentMcpServer[]) => void;
}) => {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [problem, setProblem] = useState<string>();

  const add = async () => {
    try {
      const refused = await invoke('agent/add-mcp-server', {
        name,
        url,
        token,
      });
      setProblem(refused && t(`${key}.problem.${refused}`));
      if (refused) return;
      setName('');
      setUrl('');
      setToken('');
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <Box
      display='flex'
      flexDirection='column'
      gap={16}
      width='full'
      marginBlockStart={8}
    >
      {servers.map((server) => (
        <Box key={server.id} display='flex' alignItems='center' gap={8}>
          <Box display='flex' flexDirection='column' flexGrow={1} minWidth={0}>
            <Box
              fontScale='p2m'
              color={server.enabled ? 'default' : 'hint'}
              withTruncatedText
            >
              {server.name}
            </Box>
            <Box
              fontScale='c1'
              color='hint'
              title={server.url}
              withTruncatedText
            >
              {server.hasToken
                ? t(`${key}.withToken`, { url: server.url })
                : server.url}
            </Box>
          </Box>
          <ToggleSwitch
            aria-label={t(`${key}.enabled`, { name: server.name })}
            checked={server.enabled}
            onChange={() =>
              onChange(
                servers.map((other) =>
                  other.id === server.id
                    ? { ...other, enabled: !other.enabled }
                    : other
                )
              )
            }
          />
          <IconButton
            icon='trash'
            size='small'
            title={t(`${key}.delete`, { name: server.name })}
            aria-label={t(`${key}.delete`, { name: server.name })}
            onClick={() =>
              invoke('agent/delete-mcp-server', server.id).catch(
                () => undefined
              )
            }
          />
        </Box>
      ))}
      <Box display='flex' flexDirection='column' gap={8}>
        <Box display='flex' gap={8} flexWrap='wrap'>
          <Box display='flex' flexGrow={1} flexBasis={120}>
            <TextInput
              aria-label={t(`${key}.name`)}
              placeholder={t(`${key}.namePlaceholder`)}
              value={name}
              onChange={({
                currentTarget: { value },
              }: ChangeEvent<HTMLInputElement>) => setName(value)}
            />
          </Box>
          <Box display='flex' flexGrow={3} flexBasis={200}>
            <TextInput
              aria-label={t(`${key}.url`)}
              placeholder='https://example.com/mcp'
              value={url}
              onChange={({
                currentTarget: { value },
              }: ChangeEvent<HTMLInputElement>) => setUrl(value)}
            />
          </Box>
        </Box>
        <Box display='flex' alignItems='center' gap={8}>
          <Box flexGrow={1}>
            <PasswordInput
              aria-label={t(`${key}.token`)}
              placeholder={t(`${key}.tokenPlaceholder`)}
              value={token}
              onChange={({
                currentTarget: { value },
              }: ChangeEvent<HTMLInputElement>) => setToken(value)}
            />
          </Box>
          <Button
            size='small'
            variant='primary'
            disabled={!name.trim() || !url.trim()}
            onClick={add}
          >
            {t(`${key}.add`)}
          </Button>
        </Box>
        {problem && (
          <Box fontScale='c1' color='danger' role='alert'>
            {problem}
          </Box>
        )}
      </Box>
    </Box>
  );
};
