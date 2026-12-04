import { IconButton } from '@rocket.chat/fuselage';
import { clipboard } from 'electron';
import { useTranslation } from 'react-i18next';

import { useCopiedFeedback } from '../../windowChrome/useCopiedFeedback';

/** Copies a message's text to the clipboard and shows a check mark for a moment. */
export const CopyButton = ({ text }: { text: string }) => {
  const { t } = useTranslation();
  const [hasCopied, acknowledgeCopy] = useCopiedFeedback(t('agent.copied'));

  const copy = () => {
    clipboard.writeText(text);
    acknowledgeCopy();
  };

  return (
    <IconButton
      size='tiny'
      icon={hasCopied ? 'check' : 'copy'}
      title={t('agent.copy')}
      aria-label={t('agent.copy')}
      onClick={copy}
    />
  );
};
