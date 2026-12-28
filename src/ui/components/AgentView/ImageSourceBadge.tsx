import { Box, Icon } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

export type ImageSource = { url: string; external: boolean; seen: boolean };

/** Says where an image of the agent's answer comes from, on hover and to screen readers. */
export const ImageSourceBadge = ({ url, external, seen }: ImageSource) => {
  const { t } = useTranslation();
  const from = t('agent.image.from', { host: new URL(url).host });
  const lines = external
    ? [
        t('agent.image.external'),
        from,
        t('agent.image.approved'),
        t(seen ? 'agent.image.seen' : 'agent.image.unseen'),
      ]
    : [t('agent.image.workspace'), from];

  return (
    <Box
      is='span'
      role='img'
      tabIndex={0}
      title={lines.join('\n')}
      aria-label={lines.join(' ')}
      display='inline-flex'
      alignItems='center'
      justifyContent='center'
      flexShrink={0}
      width='x24'
      height='x24'
      borderRadius='full'
      backgroundColor='light'
      elevation='1'
      color={external ? 'status-font-on-warning' : 'hint'}
    >
      <Icon name={external ? 'globe' : 'rocketchat'} size='x16' />
    </Box>
  );
};
