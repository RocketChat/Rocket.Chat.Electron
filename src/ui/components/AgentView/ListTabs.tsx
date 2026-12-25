import { css } from '@rocket.chat/css-in-js';
import { Box, Tabs, TabsItem } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

import { asksForAttention } from '../../../todos/common';
import { useTodos } from '../../../todos/ui/useTodos';
import type { ConversationListTab } from './ConversationList';

// A narrow header keeps both labels: tighter tabs, and a long first label shortens before it hides the To-do count.
const headerTabs = css`
  .rcx-tabs__wrapper {
    margin-inline: 0;
  }
  .rcx-tabs__item {
    margin-inline: 4px;
  }
  .rcx-tabs__item:first-child {
    flex-shrink: 1;
    min-width: 0;
  }
`;

/** The switch between the conversations and the To-do list. */
export const ListTabs = ({
  tab,
  onTabChange,
  inHeader = false,
}: {
  tab: ConversationListTab;
  onTabChange?: (tab: ConversationListTab) => void;
  /** In a header: no divider, because the header's border marks the edge, and the tabs fit a narrow panel. */
  inHeader?: boolean;
}) => {
  const { t } = useTranslation();
  const openTodos = useTodos().filter(asksForAttention).length;
  const tabs = (
    <Tabs stretch divider={!inHeader}>
      <TabsItem
        selected={tab !== 'todos'}
        onClick={() => onTabChange?.('conversations')}
      >
        <Box is='span' display='block' withTruncatedText>
          {t('agent.conversations')}
        </Box>
      </TabsItem>
      <TabsItem
        selected={tab === 'todos'}
        onClick={() => onTabChange?.('todos')}
      >
        {openTodos > 0
          ? t('todos.tabWithCount', { count: openTodos })
          : t('todos.title')}
      </TabsItem>
    </Tabs>
  );
  return inHeader ? <Box className={headerTabs}>{tabs}</Box> : tabs;
};
