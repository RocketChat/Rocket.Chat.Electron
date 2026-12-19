import { Box, IconButton } from '@rocket.chat/fuselage';
import { clipboard } from 'electron';
import { useTranslation } from 'react-i18next';

import { useCopiedFeedback } from '../../windowChrome/useCopiedFeedback';

export type BlockBarProps = { label: string; copyText?: string };

/** The bar over a code block or table in an answer: its language and a Copy button. */
export const BlockBar = ({ label, copyText }: BlockBarProps) => {
  const { t } = useTranslation();
  const [hasCopied, acknowledgeCopy] = useCopiedFeedback(t('agent.copied'));

  return (
    <Box
      display='flex'
      alignItems='center'
      justifyContent='space-between'
      fontScale='c1'
      color='hint'
    >
      <span>{label}</span>
      {copyText !== undefined && (
        <IconButton
          size='tiny'
          icon={hasCopied ? 'check' : 'copy'}
          title={t('agent.copy')}
          aria-label={t('agent.copy')}
          onClick={() => {
            clipboard.writeText(copyText);
            acknowledgeCopy();
          }}
        />
      )}
    </Box>
  );
};
