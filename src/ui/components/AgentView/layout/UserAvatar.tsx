import { Avatar, Box } from '@rocket.chat/fuselage';

/** The user's workspace avatar, or an empty tile of the same size while it is unknown. */
export const UserAvatar = ({ url }: { url: string | null | undefined }) =>
  url ? (
    <Avatar size='x36' url={url} alt='' />
  ) : (
    <Box
      flexShrink={0}
      width='x36'
      height='x36'
      borderRadius='medium'
      backgroundColor='tint'
    />
  );
