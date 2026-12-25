import {
  Box,
  Button,
  ButtonGroup,
  Icon,
  TextInput,
} from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentEntry, AgentSkillCard } from '../../../agent/common';
import {
  MAX_SKILL_DESCRIPTION_LENGTH,
  MAX_SKILL_LENGTH,
  MAX_SKILL_NAME_LENGTH,
} from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import { CardTextArea } from './CardTextArea';
import { useUnsentEdit } from './useUnsentEdit';

// The field itself carries the label for a screen reader.
const labelled = (label: string, field: ReactNode) => (
  <Box display='flex' flexDirection='column' gap={4}>
    <Box fontScale='c1' color='hint' aria-hidden>
      {label}
    </Box>
    <Box display='flex'>{field}</Box>
  </Box>
);

/** A skill the agent wrote from the conversation: only the user's click saves it. */
export const SkillDraftRow = ({
  entry,
  conversationId,
}: {
  entry: AgentEntry;
  conversationId: string | null;
}) => {
  const { t } = useTranslation();
  const card = entry.data as AgentSkillCard;
  const name = useUnsentEdit(conversationId, `${entry.ref}:name`, card.name);
  const description = useUnsentEdit(
    conversationId,
    `${entry.ref}:description`,
    card.description
  );
  const instructions = useUnsentEdit(conversationId, entry.ref, entry.text);
  const [isSaving, setIsSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const save = () => {
    const id = entry.ref?.replace('skill:', '');
    if (!id || !conversationId) return;
    setProblem(null);
    setIsSaving(true);
    invoke('agent/save-skill', conversationId, id, {
      name: name.text,
      description: description.text,
      instructions: instructions.text,
    })
      .then((isSaved) => {
        if (!isSaved) {
          setProblem(t('agent.skillDraft.taken'));
          return;
        }
        [name, description, instructions].forEach((field) =>
          field.dropEdit(field.text)
        );
      })
      .catch(() => setProblem(t('agent.skillDraft.failed')))
      .finally(() => setIsSaving(false));
  };

  return (
    <Box
      display='flex'
      flexDirection='column'
      gap={8}
      paddingInline={12}
      paddingBlock={8}
      borderWidth='default'
      borderColor='extra-light'
      borderRadius='medium'
      role='group'
      aria-label={t('agent.skillDraft.title')}
    >
      <Box display='flex' alignItems='center' gap={6} color='hint'>
        <Icon name='lightning' size='x16' />
        <Box fontScale='c2' color='default'>
          {t('agent.skillDraft.title')}
        </Box>
      </Box>
      {labelled(
        t('agent.skillDraft.name'),
        <TextInput
          small
          value={name.text}
          maxLength={MAX_SKILL_NAME_LENGTH}
          readOnly={card.isSaved}
          aria-label={t('agent.skillDraft.name')}
          onChange={(event) => name.setText(event.currentTarget.value)}
        />
      )}
      {labelled(
        t('agent.skillDraft.description'),
        <CardTextArea
          minHeight='2lh'
          value={description.text}
          maxLength={MAX_SKILL_DESCRIPTION_LENGTH}
          readOnly={card.isSaved}
          aria-label={t('agent.skillDraft.description')}
          onChange={(event) => description.setText(event.currentTarget.value)}
        />
      )}
      {labelled(
        t('agent.skillDraft.instructions'),
        <CardTextArea
          value={instructions.text}
          maxLength={MAX_SKILL_LENGTH}
          readOnly={card.isSaved}
          aria-label={t('agent.skillDraft.instructions')}
          onChange={(event) => instructions.setText(event.currentTarget.value)}
        />
      )}
      <Box fontScale='c1' color='hint' role='status'>
        {card.isSaved
          ? t('agent.skillDraft.saved', { name: card.name })
          : t('agent.skillDraft.hint')}
      </Box>
      {problem && (
        <Box fontScale='c1' color='danger' role='alert'>
          {problem}
        </Box>
      )}
      {!card.isSaved && (
        <ButtonGroup>
          <Button
            size='small'
            variant='primary'
            disabled={
              isSaving || !name.text.trim() || !instructions.text.trim()
            }
            onClick={save}
          >
            {t('agent.skillDraft.save')}
          </Button>
        </ButtonGroup>
      )}
    </Box>
  );
};
