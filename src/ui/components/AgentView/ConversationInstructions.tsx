import {
  Box,
  Button,
  ButtonGroup,
  Field,
  FieldDescription,
  FieldLabel,
  FieldRow,
  TextAreaInput,
  Tile,
} from '@rocket.chat/fuselage';
import type { ComponentProps } from 'react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { MAX_CONVERSATION_INSTRUCTIONS_LENGTH } from '../../../agent/common';
import { RoomInstructions } from './RoomInstructions';

type ConversationInstructionsProps = {
  instructions: string | null;
  /** The open room, to save the text as its default; absent when no room is open. */
  room?: Omit<ComponentProps<typeof RoomInstructions>, 'text'>;
  onSave: (text: string) => void;
  onCancel: () => void;
};

/**
 * Edits the text that the agent follows in each answer of one conversation. It floats over the
 * transcript, so the transcript keeps its place.
 */
export const ConversationInstructions = ({
  instructions,
  room,
  onSave,
  onCancel,
}: ConversationInstructionsProps) => {
  const { t } = useTranslation();
  const id = useId();
  const [text, setText] = useState(instructions ?? '');
  return (
    <Box
      is='section'
      role='dialog'
      aria-label={t('agent.instructions.title')}
      position='absolute'
      data-qa='agent-instructions-popover'
      style={{
        insetBlockStart: 8,
        insetInlineEnd: 8,
        zIndex: 2,
        width: 'min(400px, calc(100% - 16px))',
      }}
    >
      <Tile elevation='2' flush>
        <Box padding={16}>
          <Field>
            <FieldLabel htmlFor={id}>
              {t('agent.instructions.title')}
            </FieldLabel>
            <FieldDescription>
              {t(
                room
                  ? 'agent.instructions.descriptionInRoom'
                  : 'agent.instructions.description'
              )}{' '}
              {t('agent.instructions.scheduled')}
            </FieldDescription>
            <FieldRow>
              <TextAreaInput
                id={id}
                rows={3}
                autoFocus
                value={text}
                maxLength={MAX_CONVERSATION_INSTRUCTIONS_LENGTH}
                // Keep words whole. Only a word wider than the field breaks.
                style={{ wordBreak: 'normal', overflowWrap: 'anywhere' }}
                placeholder={t('agent.instructions.placeholder')}
                onChange={(event) => setText(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') onCancel();
                }}
              />
            </FieldRow>
          </Field>
          <Box marginBlockStart={12}>
            <ButtonGroup align='end'>
              {instructions && (
                <Button
                  size='small'
                  variant='secondary-danger'
                  onClick={() => onSave('')}
                >
                  {t('agent.instructions.remove')}
                </Button>
              )}
              <Button size='small' variant='secondary' onClick={onCancel}>
                {t('agent.instructions.cancel')}
              </Button>
              <Button
                size='small'
                variant='primary'
                disabled={text.trim() === (instructions ?? '')}
                onClick={() => onSave(text)}
              >
                {t('agent.instructions.save')}
              </Button>
            </ButtonGroup>
          </Box>
          {room && <RoomInstructions {...room} text={text} />}
        </Box>
      </Tile>
    </Box>
  );
};
