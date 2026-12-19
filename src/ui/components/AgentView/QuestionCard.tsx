import {
  Box,
  Button,
  Icon,
  IconButton,
  TextInput,
} from '@rocket.chat/fuselage';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentEntry } from '../../../agent/common';
import { MAX_TYPED_ANSWER_LENGTH, TYPED_ANSWER } from '../../../agent/common';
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

/**
 * The agent's question while it waits for the answer, above the composer: the options with
 * their descriptions and number keys, a typed answer when the agent takes one, and a dismiss.
 */
export const QuestionCard = ({
  entry,
  isResponding,
  onRespond,
}: QuestionCardProps) => {
  const { t } = useTranslation();
  const [typed, setTyped] = useState('');
  const data = (entry.data ?? {}) as PermissionData;
  const requestId = permissionRequestId(entry.ref);
  const options = data.options ?? [];
  const picks = options.filter(
    ({ kind, optionId }) => kind === 'allow_once' && optionId !== TYPED_ANSWER
  );
  const takesTyped = options.some(({ optionId }) => optionId === TYPED_ANSWER);
  const dismiss = options.find(({ kind }) => kind === 'reject_once');

  const respond = (optionId: string) => {
    if (requestId && !isResponding) onRespond(requestId, optionId);
  };
  const sendTyped = () => {
    if (typed.trim()) respond(`${TYPED_ANSWER}:${typed.trim()}`);
  };

  // A digit picks an option, unless the user types in a field; Alt with a digit works there too.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.isComposing) return;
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
        <Icon name='help' size='x20' color='hint' />
        <Box flexGrow={1} minWidth={0} style={{ overflowWrap: 'anywhere' }}>
          {entry.text}
        </Box>
        {dismiss && (
          <IconButton
            size='small'
            icon='cross'
            title={t('agent.question.dismiss')}
            aria-label={t('agent.question.dismiss')}
            disabled={isResponding}
            onClick={() => respond(dismiss.optionId)}
          />
        )}
      </Box>
      <Box display='flex' flexDirection='column' gap={4}>
        {picks.map((option, index) => (
          <Button
            key={option.optionId}
            variant='secondary'
            disabled={isResponding}
            onClick={() => respond(option.optionId)}
            // An option with a description is two lines; the label starts at the number.
            style={{ height: 'auto', justifyContent: 'flex-start' }}
          >
            <Box
              display='flex'
              alignItems='baseline'
              gap={8}
              paddingBlock={4}
              textAlign='start'
            >
              {index < 9 && (
                <Box is='kbd' fontScale='c2' color='hint'>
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
        ))}
      </Box>
      {takesTyped && (
        <Box display='flex' gap={8}>
          <TextInput
            value={typed}
            maxLength={MAX_TYPED_ANSWER_LENGTH}
            placeholder={t('agent.question.typed')}
            aria-label={t('agent.question.typed')}
            disabled={isResponding}
            onChange={(event) =>
              setTyped((event.target as HTMLInputElement).value)
            }
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                sendTyped();
              }
            }}
          />
          <Button
            variant='secondary'
            disabled={isResponding || !typed.trim()}
            onClick={sendTyped}
          >
            {t('agent.question.answer')}
          </Button>
        </Box>
      )}
    </Box>
  );
};
