import { Chip } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

import { parseWorkspaceLink } from '../../../agent/common';
import { linkChipProps, MessageChip } from './MessageChip';

type LinkChipProps = {
  link: string;
  /** The workspace of the conversation; a link to any other place shows as it is. */
  workspaceUrl: string | null;
  /** Without it, the chip shows a link of a sent message. */
  onRemove?: () => void;
};

/** A link that goes with a message to the agent: a workspace message shows its author and first words, any other link its address. */
export const LinkChip = ({ link, workspaceUrl, onRemove }: LinkChipProps) => {
  const { t } = useTranslation();
  const parsed = workspaceUrl
    ? parseWorkspaceLink(link, workspaceUrl)
    : undefined;
  if (workspaceUrl && parsed && !('error' in parsed) && parsed.messageId) {
    return (
      <MessageChip
        link={link}
        workspaceUrl={workspaceUrl}
        roomType={parsed.roomType}
        onRemove={onRemove}
      />
    );
  }
  return (
    <Chip {...linkChipProps(t, { label: link, title: link }, onRemove)}>
      {link}
    </Chip>
  );
};
