import { Box, IconButton } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

const key = 'settings.options.agentMemories';

/** What the agent keeps about the user from one conversation to the next, each with Delete. */
export const AgentMemories = ({
  aboutUser = '',
  savedAt,
  onDeleteAboutUser,
}: {
  aboutUser: string | undefined;
  savedAt: number | undefined;
  onDeleteAboutUser: () => void;
}) => {
  const { t, i18n } = useTranslation();

  if (!aboutUser.trim()) {
    return (
      <Box fontScale='c1' color='hint' marginBlockStart={8}>
        {t(`${key}.empty`)}
      </Box>
    );
  }

  return (
    <Box
      display='flex'
      alignItems='center'
      gap={8}
      width='full'
      marginBlockStart={8}
      aria-label={t(`${key}.aboutUser`)}
    >
      <Box display='flex' flexDirection='column' flexGrow={1} minWidth={0}>
        <Box fontScale='p2m' withTruncatedText>
          {t(`${key}.aboutUser`)}
        </Box>
        <Box fontScale='c1' color='hint' withTruncatedText>
          {aboutUser.trim()}
        </Box>
        {savedAt !== undefined && (
          <Box fontScale='c1' color='hint'>
            {t(`${key}.savedAt`, {
              date: new Intl.DateTimeFormat(i18n.language, {
                dateStyle: 'medium',
                timeStyle: 'short',
              }).format(savedAt),
            })}
          </Box>
        )}
      </Box>
      <IconButton
        icon='trash'
        size='small'
        title={t(`${key}.delete`)}
        aria-label={t(`${key}.delete`)}
        onClick={onDeleteAboutUser}
      />
    </Box>
  );
};
