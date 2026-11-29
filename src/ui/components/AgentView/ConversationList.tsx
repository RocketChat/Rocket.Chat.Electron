import { Box, Button, IconButton, Select } from '@rocket.chat/fuselage';
import type { Key } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentConversation } from '../../../agent/common';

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
      <Box display='flex' flexShrink={0}>
        <Select
          aria-label={t('agent.workspace')}
          options={workspaces.map(({ url, title }) => [url, title])}
          value={workspaceUrl}
          onChange={(key: Key) => onSelectWorkspace(String(key))}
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
