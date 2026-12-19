import { Tabs, TabsItem } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

import { asksForAttention } from '../../../todos/common';
import { useTodos } from '../../../todos/ui/useTodos';
import type { ConversationListTab } from './ConversationList';

/** The switch between the conversations and the To-do list. */
export const ListTabs = ({
  tab,
  onTabChange,
  divider = true,
}: {
  tab: ConversationListTab;
  onTabChange?: (tab: ConversationListTab) => void;
  /** Off in a header, whose own border already marks the edge. */
  divider?: boolean;
}) => {
  const { t } = useTranslation();
  const openTodos = useTodos().filter(asksForAttention).length;
  return (
    <Tabs stretch divider={divider}>
      <TabsItem
        selected={tab !== 'todos'}
        onClick={() => onTabChange?.('conversations')}
      >
        {t('agent.conversations')}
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
};
