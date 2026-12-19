import { Box, Icon } from '@rocket.chat/fuselage';
import { useSelector } from 'react-redux';

import type { RootState } from '../../../store/rootReducer';

/** The workspace's own icon, as on its tab; the Rocket.Chat icon when it has none. */
export const WorkspaceIcon = ({ url }: { url: string }) => {
  const favicon = useSelector(
    ({ servers }: RootState) =>
      servers.find((server) => server.url === url)?.favicon
  );

  return favicon ? (
    <Box
      is='img'
      src={favicon}
      alt=''
      flexShrink={0}
      width='x20'
      height='x20'
      borderRadius='medium'
      style={{ objectFit: 'contain' }}
    />
  ) : (
    <Box is='span' display='flex' flexShrink={0} color='hint'>
      <Icon name='rocketchat' size='x20' />
    </Box>
  );
};
