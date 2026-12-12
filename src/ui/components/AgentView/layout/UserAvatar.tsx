import { Avatar, Box } from '@rocket.chat/fuselage';

/** The user's workspace avatar, or an empty tile of the same size while it is unknown. */
export const UserAvatar = ({ url }: { url: string | null | undefined }) =>
  url ? (
    // A long name in the same line does not squeeze it.
    <Box display='flex' flexShrink={0}>
      <Avatar size='x20' url={url} alt='' />
    </Box>
  ) : (
    <Box
      flexShrink={0}
      width='x20'
      height='x20'
      borderRadius='medium'
      backgroundColor='tint'
    />
  );
