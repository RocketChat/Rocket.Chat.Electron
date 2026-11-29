import {
  Box,
  Button,
  IconButton,
  Option,
  SelectLegacy,
} from '@rocket.chat/fuselage';
import type { OptionProps } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

import type { AgentConversation } from '../../../agent/common';
import { WorkspaceIcon } from './WorkspaceIcon';

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
];

const relativeTime = (time: number, language: string): string => {
  const format = new Intl.RelativeTimeFormat(language, { numeric: 'auto' });
  const elapsed = time - Date.now();
  for (const [unit, size] of UNITS) {
    if (Math.abs(elapsed) >= size) {
      return format.format(Math.round(elapsed / size), unit);
    }
  }
  return format.format(0, 'minute');
};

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
  onDelete: (id: string) => void;
  onNew: () => void;
};

export const ConversationList = ({
  workspaces,
  workspaceUrl,
  onSelectWorkspace,
  conversations,
  selectedId,
  onSelect,
  onDelete,
  onNew,
}: ConversationListProps) => {
  const { t, i18n } = useTranslation();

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
      <Button small secondary icon='plus' onClick={onNew}>
        {t('agent.newConversation')}
      </Button>
      <Box
        is='ul'
        aria-label={t('agent.conversations')}
        display='flex'
        flexDirection='column'
        gap={2}
        margin={0}
        padding={0}
        style={{ listStyle: 'none', overflowY: 'auto', minHeight: 0 }}
      >
        {conversations.length === 0 && (
          <Box is='li' fontScale='c1' color='hint' paddingBlock={8}>
            {t('agent.noConversations')}
          </Box>
        )}
        {conversations.map((conversation) => {
          const isSelected = conversation.id === selectedId;
          return (
            <Box
              is='li'
              key={conversation.id}
              display='flex'
              alignItems='center'
              gap={4}
              borderRadius={4}
              bg={isSelected ? 'selected' : undefined}
            >
              <Box
                is='button'
                type='button'
                aria-current={isSelected ? 'true' : undefined}
                onClick={() => onSelect(conversation.id)}
                display='flex'
                flexDirection='column'
                flexGrow={1}
                paddingBlock={6}
                paddingInline={8}
                color='default'
                style={{
                  minWidth: 0,
                  border: 0,
                  background: 'none',
                  textAlign: 'start',
                  cursor: 'pointer',
                }}
              >
                <Box fontScale='p2m' withTruncatedText>
                  {conversation.title || t('agent.newConversation')}
                </Box>
                <Box fontScale='c1' color='hint'>
                  {relativeTime(conversation.updatedAt, i18n.language)}
                </Box>
              </Box>
              <Box flexShrink={0} paddingInlineEnd={4}>
                <IconButton
                  tiny
                  icon='trash'
                  title={t('agent.deleteConversation')}
                  aria-label={t('agent.deleteConversation')}
                  onClick={() => onDelete(conversation.id)}
                />
              </Box>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
};
