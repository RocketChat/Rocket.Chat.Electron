import { MessageToolbarItem } from '@rocket.chat/fuselage';
import { createContext, useContext } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * False while the composer holds a draft, which an edit would replace. Not a prop of the
 * log, so the first letter of a draft renders this action and not the whole transcript.
 */
export const CanEditPromptContext = createContext(true);

/** Puts the last prompt back in the composer. */
export const EditPromptAction = ({
  isWorking,
  onClick,
}: {
  isWorking: boolean;
  onClick: () => void;
}) => {
  const { t } = useTranslation();
  const canEditPrompt = useContext(CanEditPromptContext);
  return (
    <MessageToolbarItem
      icon='edit'
      title={t('agent.editPrompt')}
      aria-label={t('agent.editPrompt')}
      disabled={isWorking || !canEditPrompt}
      onClick={onClick}
    />
  );
};
