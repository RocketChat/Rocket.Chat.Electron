import { Avatar, Box } from '@rocket.chat/fuselage';
import { useEffect, useState } from 'react';

import type { AgentMention } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';

// The list opens on every `@` and `#`; load each avatar once.
const avatars = new Map<string, Promise<string | null>>();

const loadAvatar = (workspaceUrl: string, mention: AgentMention) => {
  const key = [
    workspaceUrl,
    mention.kind,
    mention.kind === 'user' ? mention.username : mention.id,
  ].join('\n');
  let avatar = avatars.get(key);
  if (!avatar) {
    // A missing avatar leaves the empty frame.
    avatar = invoke('agent/mention-avatar', workspaceUrl, mention).catch(
      () => null
    );
    avatars.set(key, avatar);
  }
  return avatar;
};

/** The picture of a person or a room in the mention list. */
export const MentionAvatar = ({
  workspaceUrl,
  mention,
}: {
  workspaceUrl: string;
  mention: AgentMention;
}) => {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    loadAvatar(workspaceUrl, mention).then((next) => current && setUrl(next));
    return () => {
      current = false;
    };
    // An item keeps its avatar while the results narrow.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceUrl, mention.id]);

  return url ? (
    <Avatar size='x28' url={url} alt='' />
  ) : (
    <Box width='x28' height='x28' borderRadius={4} bg='tint' />
  );
};
