import { Box, Chip, Icon } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

/** Shows that the open conversation has instructions, and opens their editor. */
export const ConversationInstructionsChip = ({
  onClick,
}: {
  onClick: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <Box display='flex' paddingInline={16} paddingBlock={4}>
      <Chip
        renderDismissSymbol={() => null}
        title={t('agent.instructions.mark')}
        data-qa='agent-instructions-chip'
        onClick={onClick}
      >
        <Icon name='note' size='x16' /> {t('agent.instructions.chip')}
      </Chip>
    </Box>
  );
};
