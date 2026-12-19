import { Box, Icon, IconButton } from '@rocket.chat/fuselage';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentPlanStep } from '../../../agent/common';

const stepMark = (status: AgentPlanStep['status']) => {
  if (status === 'completed') {
    return (
      <Icon name='circle-check' size='x16' color='status-font-on-success' />
    );
  }
  if (status === 'in_progress') {
    return <Icon name='circle-half' size='x16' color='info' />;
  }
  return <Icon name='circle-unfilled' size='x16' color='hint' />;
};

/** The steps of the agent's plan, so the user sees where a long task is without reading the answer. */
export const PlanList = ({ steps }: { steps: AgentPlanStep[] }) => {
  const { t } = useTranslation();
  // null follows the plan: a finished plan folds to one line until the user opens it.
  const [userCollapsed, setCollapsed] = useState<boolean | null>(null);
  const done = steps.filter(({ status }) => status === 'completed').length;
  const allDone = steps.length > 0 && done === steps.length;
  const collapsed = userCollapsed ?? allDone;
  const current = steps.find(({ status }) => status === 'in_progress');
  const toggle = t(collapsed ? 'agent.plan.expand' : 'agent.plan.collapse');
  return (
    <Box
      is='section'
      aria-label={t('agent.plan.title')}
      data-qa='agent-plan'
      display='flex'
      flexDirection='column'
      gap={4}
      marginInline={24}
      marginBlockStart={8}
      paddingBlock={8}
      paddingInline={12}
      borderWidth='default'
      borderColor='light'
      borderRadius='medium'
      backgroundColor='light'
    >
      <Box display='flex' alignItems='center' gap={8}>
        <IconButton
          size='small'
          icon={collapsed ? 'chevron-up' : 'chevron-down'}
          title={toggle}
          aria-label={toggle}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed(!collapsed)}
        />
        <Box fontScale='p2b' flexShrink={0}>
          {t('agent.plan.title')}
        </Box>
        <Box
          fontScale='c1'
          color={allDone ? 'status-font-on-success' : 'hint'}
          flexShrink={0}
          data-qa='agent-plan-progress'
        >
          {t(allDone ? 'agent.plan.allDone' : 'agent.plan.progress', {
            done,
            total: steps.length,
          })}
        </Box>
        {collapsed && current && (
          <Box fontScale='c1' color='hint' minWidth={0} withTruncatedText>
            {current.text}
          </Box>
        )}
      </Box>
      {!collapsed && (
        <Box is='ol' margin={0} padding={0} maxHeight={160} overflowY='auto'>
          {steps.map((step, index) => (
            <Box
              is='li'
              key={index}
              display='flex'
              alignItems='flex-start'
              gap={8}
              paddingBlock={2}
              fontScale={step.status === 'in_progress' ? 'p2b' : 'p2'}
              color={step.status === 'in_progress' ? 'default' : 'hint'}
              data-status={step.status}
              aria-label={`${step.text} (${t(`agent.plan.status.${step.status}`)})`}
            >
              <Box display='flex' paddingBlock={2} flexShrink={0} aria-hidden>
                {stepMark(step.status)}
              </Box>
              <Box minWidth={0} style={{ overflowWrap: 'anywhere' }}>
                {step.text}
              </Box>
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
};
