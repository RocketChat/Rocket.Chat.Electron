import {
  Box,
  Icon,
  IconButton,
  Option,
  SelectLegacy,
  TextInput,
  Throbber,
} from '@rocket.chat/fuselage';
import type { OptionProps } from '@rocket.chat/fuselage';
import type { MouseEvent } from 'react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentConversation, AgentStatus } from '../../../agent/common';
import { WorkspaceIcon } from './WorkspaceIcon';
import { ConversationCard } from './styles';

const UNITS: [string, number][] = [
  ['week', 7 * 86_400_000],
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
];

/** How long ago, in the short form of a chat list: 5m, 1h, 3d. */
export const shortTimeAgo = (
  time: number,
  language: string,
  now = Date.now()
) => {
  const elapsed = Math.max(0, now - time);
  if (elapsed >= 5 * UNITS[0][1]) {
    return new Date(time).toLocaleDateString(language, {
      month: 'short',
      day: 'numeric',
    });
  }
  const [unit, size] =
    UNITS.find(([, length]) => elapsed >= length) ?? UNITS[UNITS.length - 1];
  return new Intl.NumberFormat(language, {
    style: 'unit',
    unit,
    unitDisplay: 'narrow',
  }).format(Math.max(1, Math.floor(elapsed / size)));
};

// The agent's command name, as a person reads it.
const agentName = (agent: string) =>
  agent.charAt(0).toUpperCase() + agent.slice(1);

// The legacy Select is the one that renders custom options; the value of each is the workspace URL.
const renderWorkspaceOption = (props: OptionProps) => (
  <Option {...props} avatar={<WorkspaceIcon url={String(props.value)} />} />
);

const renderSelectedWorkspace = ({
  value,
  label,
}: {
  value: string;
  label: string;
}) => (
  <Box
    is='span'
    display='flex'
    alignItems='center'
    flexGrow={1}
    gap={8}
    marginInline={4}
    minWidth={0}
    fontScale='p2'
    color='default'
  >
    <WorkspaceIcon url={value} />
    <Box is='span' withTruncatedText>
      {label}
    </Box>
  </Box>
);

type ConversationListProps = {
  workspaces: { url: string; title: string }[];
  workspaceUrl: string | null;
  onSelectWorkspace: (url: string) => void;
  conversations: AgentConversation[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Opens the conversation's menu, where it can be deleted. */
  onMenu: (id: string) => void;
  onNew: () => void;
  statuses: Record<string, { status: AgentStatus }>;
};

export const ConversationList = ({
  workspaces,
  workspaceUrl,
  onSelectWorkspace,
  conversations,
  selectedId,
  onSelect,
  onMenu,
  onNew,
  statuses,
}: ConversationListProps) => {
  const { t, i18n } = useTranslation();
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const shown = term
    ? conversations.filter(({ title }) => title.toLowerCase().includes(term))
    : conversations;

  return (
    <Box
      display='flex'
      flexDirection='column'
      gap={8}
      padding={12}
      borderInlineEndWidth={1}
      borderColor='extra-light'
      style={{ width: 240, minWidth: 240, minHeight: 0 }}
    >
      {/* The Select grows to fill a flex column; its own row keeps its height. */}
      {/* The legacy Select's chevron takes the text color around it. */}
      <Box display='flex' flexShrink={0} color='default'>
        <SelectLegacy
          // It keeps its own value; a new key follows a change from outside, such as a hand-off.
          key={workspaceUrl}
          aria-label={t('agent.workspace')}
          options={workspaces.map(({ url, title }) => [url, title])}
          value={workspaceUrl ?? undefined}
          onChange={onSelectWorkspace}
          renderItem={renderWorkspaceOption}
          renderSelected={renderSelectedWorkspace}
        />
      </Box>
      <Box display='flex' alignItems='center' gap={4} flexShrink={0}>
        <TextInput
          small
          value={search}
          placeholder={t('agent.search.placeholder')}
          aria-label={t('agent.search.placeholder')}
          addon={<Icon name='magnifier' size='x16' />}
          onChange={(event) =>
            setSearch((event.target as HTMLInputElement).value)
          }
        />
        <IconButton
          small
          icon='edit-rounded'
          title={t('agent.newConversation')}
          aria-label={t('agent.newConversation')}
          onClick={onNew}
        />
      </Box>
      <Box
        is='ul'
        aria-label={t('agent.conversations')}
        display='flex'
        flexDirection='column'
        gap={4}
        margin={0}
        padding={0}
        style={{ listStyle: 'none', overflowY: 'auto', minHeight: 0 }}
      >
        {shown.length === 0 && (
          <Box is='li' fontScale='c1' color='hint' paddingBlock={8}>
            {t(term ? 'agent.search.none' : 'agent.noConversations')}
          </Box>
        )}
        {shown.map((conversation) => {
          const isSelected = conversation.id === selectedId;
          const status = statuses[conversation.id]?.status;
          const isWorking = status === 'working' || status === 'starting';
          return (
            <ConversationCard key={conversation.id} data-selected={isSelected}>
              <Box
                is='button'
                type='button'
                aria-current={isSelected ? 'true' : undefined}
                onClick={() => onSelect(conversation.id)}
                // The menu key and Shift+F10 open it from the keyboard too.
                onContextMenu={(event: MouseEvent) => {
                  event.preventDefault();
                  onMenu(conversation.id);
                }}
                display='flex'
                flexDirection='column'
                gap={2}
                width='full'
                paddingBlock={8}
                paddingInline={10}
                color='default'
                style={{
                  border: 0,
                  background: 'none',
                  textAlign: 'start',
                  cursor: 'pointer',
                }}
              >
                <Box
                  fontScale='p2b'
                  withTruncatedText
                  title={conversation.title || undefined}
                >
                  {conversation.title || t('agent.newConversation')}
                </Box>
                <Box
                  display='flex'
                  alignItems='center'
                  gap={8}
                  minWidth={0}
                  fontScale='c1'
                  color='hint'
                >
                  <Box
                    is='span'
                    flexShrink={0}
                    title={new Date(conversation.updatedAt).toLocaleString(
                      i18n.language
                    )}
                  >
                    {shortTimeAgo(conversation.updatedAt, i18n.language)}
                  </Box>
                  <Box
                    is='span'
                    display='flex'
                    alignItems='center'
                    gap={4}
                    flexGrow={1}
                    minWidth={0}
                    color={status === 'error' ? 'danger' : 'hint'}
                  >
                    {isWorking && <Throbber size='x8' inheritColor />}
                    {status === 'error' && <Icon name='warning' size='x16' />}
                    {(isWorking || status === 'error') && (
                      <Box is='span' withTruncatedText>
                        {t(`agent.status.${status}`)}
                      </Box>
                    )}
                  </Box>
                  {/* The shared tooltip shows each line of the title on its own row. */}
                  <Box
                    is='span'
                    display='flex'
                    flexShrink={0}
                    color='hint'
                    title={[agentName(conversation.agent), conversation.model]
                      .filter(Boolean)
                      .join('\n')}
                  >
                    <Icon name='stars' size='x16' />
                  </Box>
                </Box>
              </Box>
            </ConversationCard>
          );
        })}
      </Box>
    </Box>
  );
};
