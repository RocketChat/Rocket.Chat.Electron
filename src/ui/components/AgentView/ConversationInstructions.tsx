import {
  Box,
  Button,
  ButtonGroup,
  Field,
  FieldDescription,
  FieldLabel,
  FieldRow,
  TextAreaInput,
} from '@rocket.chat/fuselage';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { MAX_CONVERSATION_INSTRUCTIONS_LENGTH } from '../../../agent/common';

type ConversationInstructionsProps = {
  instructions: string | null;
  onSave: (text: string) => void;
  onCancel: () => void;
};

/** Edits the text that the agent follows in each answer of one conversation. */
export const ConversationInstructions = ({
  instructions,
  onSave,
  onCancel,
}: ConversationInstructionsProps) => {
  const { t } = useTranslation();
  const id = useId();
  const [text, setText] = useState(instructions ?? '');
  return (
    <Box
      is='section'
      aria-label={t('agent.instructions.title')}
      padding={16}
      borderBlockEndWidth='default'
      borderColor='extra-light'
    >
      <Field>
        <FieldLabel htmlFor={id}>{t('agent.instructions.title')}</FieldLabel>
        <FieldDescription>
          {t('agent.instructions.description')}
        </FieldDescription>
        <FieldRow>
          <TextAreaInput
            id={id}
            rows={4}
            autoFocus
            value={text}
            maxLength={MAX_CONVERSATION_INSTRUCTIONS_LENGTH}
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
    </Box>
  );
};
