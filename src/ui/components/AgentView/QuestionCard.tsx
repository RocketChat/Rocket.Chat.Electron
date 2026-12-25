import { Box, Button, Icon, IconButton } from '@rocket.chat/fuselage';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentEntry } from '../../../agent/common';
import { TYPED_ANSWER } from '../../../agent/common';
import type { PermissionData } from './transcript';
import { permissionRequestId } from './transcript';

type QuestionCardProps = {
  entry: AgentEntry;
  isResponding: boolean;
  onRespond: (requestId: string, optionId: string | null) => void;
};

const isEditable = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT');

/** Whether the question takes a typed answer, which the user writes in the composer. */
export const takesTypedAnswer = (entry: AgentEntry): boolean =>
  ((entry.data ?? {}) as PermissionData).options?.some(
    ({ optionId }) => optionId === TYPED_ANSWER
  ) ?? false;

/**
 * The agent's question while it waits for the answer, above the composer: the options with
 * their descriptions, number keys and the picked mark, its place among the questions of the
 * form with Previous and Next, a Skip, and a control that folds the card.
 */
export const QuestionCard = ({
  entry,
  isResponding,
  onRespond,
}: QuestionCardProps) => {
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useState(false);
  const data = (entry.data ?? {}) as PermissionData;
  const requestId = permissionRequestId(entry.ref);
  const options = data.options ?? [];
  const { step } = data;
  const [chosen, setChosen] = useState<string | undefined>(step?.selected);
  const picks = options.filter(
    ({ kind, optionId }) => kind === 'allow_once' && optionId !== TYPED_ANSWER
  );
  const takesTyped = takesTypedAnswer(entry);
  const navigation = (optionId: string) =>
    options.find(
      (option) => option.optionId === optionId && option._meta?.navigation
    );
  const previous = navigation('previous');
  const next = navigation('next');
  const skip = options.find(
    ({ kind, _meta }) => kind === 'reject_once' && !_meta?.navigation
  );

  const respond = (optionId: string) => {
    if (!requestId || isResponding) return;
    setChosen(optionId);
    onRespond(requestId, optionId);
  };

  // A digit picks an option, unless the user types in a field; Alt with a digit works there too.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (collapsed || event.metaKey || event.ctrlKey || event.isComposing) {
        return;
      }
      const digit = event.altKey
        ? Number(event.code.replace('Digit', ''))
        : !isEditable(event.target) && Number(event.key);
      if (!digit || digit < 1 || digit > Math.min(picks.length, 9)) return;
      event.preventDefault();
      respond(picks[digit - 1].optionId);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  });

  if (!requestId) return null;

  return (
    <Box
      role='group'
      aria-label={entry.text}
      display='flex'
      flexDirection='column'
      gap={8}
      marginInline={24}
      marginBlockStart={8}
      padding={12}
      borderWidth='default'
      borderColor='light'
      borderRadius='medium'
      backgroundColor='light'
    >
      <Box display='flex' alignItems='flex-start' gap={8} fontScale='p2b'>
        <IconButton
          size='small'
          icon={collapsed ? 'chevron-up' : 'chevron-down'}
          title={t(
            collapsed ? 'agent.question.expand' : 'agent.question.collapse'
          )}
          aria-label={t(
            collapsed ? 'agent.question.expand' : 'agent.question.collapse'
          )}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((current) => !current)}
        />
        <Box
          flexGrow={1}
          minWidth={0}
          withTruncatedText={collapsed}
          style={collapsed ? undefined : { overflowWrap: 'anywhere' }}
        >
          {entry.text}
        </Box>
        {step && (
          <Box fontScale='c1' color='hint' flexShrink={0} paddingBlock={4}>
            {t('agent.question.step', {
              index: step.index + 1,
              total: step.total,
            })}
          </Box>
        )}
        {skip && (
          <Button
            size='small'
            variant='secondary'
            disabled={isResponding}
            onClick={() => respond(skip.optionId)}
          >
            {t('agent.question.skip')}
          </Button>
        )}
      </Box>
      {!collapsed && (
        <>
          <Box display='flex' flexDirection='column' gap={4}>
            {picks.map((option, index) => {
              const selected = chosen === option.optionId;
              return (
                <Button
                  key={option.optionId}
                  variant='secondary'
                  aria-pressed={selected}
                  disabled={isResponding}
                  onClick={() => respond(option.optionId)}
                  // An option with a description is two lines; the label starts at the mark.
                  style={{ height: 'auto', justifyContent: 'flex-start' }}
                >
                  <Box
                    display='flex'
                    alignItems='center'
                    gap={8}
                    paddingBlock={4}
                    textAlign='start'
                  >
                    <Icon
                      name={selected ? 'circle-check' : 'circle-unfilled'}
                      size='x20'
                      color={selected ? 'info' : 'hint'}
                    />
                    {index < 9 && (
                      <Box
                        is='kbd'
                        fontScale='c2'
                        color='default'
                        minWidth={20}
                        paddingInline={4}
                        borderWidth='default'
                        borderColor='light'
                        borderRadius='small'
                        backgroundColor='surface-light'
                        textAlign='center'
                      >
                        {index + 1}
                      </Box>
                    )}
                    <Box display='flex' flexDirection='column' minWidth={0}>
                      <Box fontScale='p2m' style={{ whiteSpace: 'normal' }}>
                        {option.name}
                      </Box>
                      {option._meta?.description && (
                        <Box
                          fontScale='c1'
                          color='hint'
                          style={{ whiteSpace: 'normal' }}
                        >
                          {option._meta.description}
                        </Box>
                      )}
                    </Box>
                  </Box>
                </Button>
              );
            })}
          </Box>
          {(takesTyped || previous || next) && (
            <Box display='flex' alignItems='center' gap={8}>
              <Box flexGrow={1} fontScale='c1' color='hint'>
                {takesTyped &&
                  t(
                    chosen === TYPED_ANSWER
                      ? 'agent.question.typedChosen'
                      : 'agent.question.typed'
                  )}
              </Box>
              {previous && (
                <Button
                  size='small'
                  variant='secondary'
                  disabled={isResponding}
                  onClick={() => respond(previous.optionId)}
                >
                  {t('agent.question.previous')}
                </Button>
              )}
              {next && (
                <Button
                  size='small'
                  variant='secondary'
                  disabled={isResponding}
                  onClick={() => respond(next.optionId)}
                >
                  {t('agent.question.next')}
                </Button>
              )}
            </Box>
          )}
        </>
      )}
    </Box>
  );
};
