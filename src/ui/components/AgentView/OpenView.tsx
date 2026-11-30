import { Box, Chip, Icon } from '@rocket.chat/fuselage';
import type { ComponentProps } from 'react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import type { AgentPromptView, ParsedLink } from '../../../agent/common';
import { parseWorkspaceLink, viewLinkOf } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import type { RootState } from '../../../store/rootReducer';

type IconName = ComponentProps<typeof Icon>['name'];

const ROOM_ICONS: Record<ParsedLink['roomType'], IconName> = {
  channel: 'hash',
  group: 'hashtag-lock',
  direct: 'at',
  live: 'headset',
};

const VIEW_PATH = /\/(channel|group|direct|live)\/[^/]+(\/thread\/)?/;

/** The icon of a room or thread link, as the workspace's sidebar shows the room. */
export const viewIcon = (link: string): IconName => {
  const match = VIEW_PATH.exec(new URL(link).pathname);
  if (!match) return 'hash';
  return match[2] ? 'thread' : ROOM_ICONS[match[1] as ParsedLink['roomType']];
};

// The names the panel already asked for, so a room is looked up once while the app runs.
const roomLabels = new Map<string, Promise<string | null>>();

const roomLabel = (workspaceUrl: string, link: string, room: string) => {
  const key = `${workspaceUrl}\n${room}`;
  let label = roomLabels.get(key);
  if (!label) {
    label = invoke('agent/view-label', workspaceUrl, link).catch(() => null);
    roomLabels.set(key, label);
    // A failed lookup is tried again the next time the room opens.
    void label.then((value) => value === null && roomLabels.delete(key));
  }
  return label;
};

/**
 * The room or thread open in the workspace view, with the name its chip shows, until the
 * user removes it. Undefined while the view shows a page that is not a room.
 */
export const useOpenView = (workspaceUrl: string | null) => {
  const pageUrl = useSelector(
    ({ servers }: RootState) =>
      servers.find(({ url }) => url === workspaceUrl)?.lastPath
  );
  const view = useViewOf(workspaceUrl, pageUrl);
  // A removed chip comes back when another room or thread opens.
  const [removedLink, setRemovedLink] = useState<string | null>(null);
  const link = view?.link;
  useEffect(() => {
    setRemovedLink((removed) => (removed === link ? removed : null));
  }, [link]);
  return {
    view: view?.link === removedLink ? undefined : view,
    removeView: () => setRemovedLink(view?.link ?? null),
  };
};

const useViewOf = (
  workspaceUrl: string | null,
  pageUrl: string | undefined
): AgentPromptView | undefined => {
  const { t } = useTranslation();
  const link = workspaceUrl ? viewLinkOf(pageUrl, workspaceUrl) : undefined;
  const parsed =
    workspaceUrl && link ? parseWorkspaceLink(link, workspaceUrl) : undefined;
  const room = parsed && !('error' in parsed) ? parsed : undefined;
  // A direct message or an omnichannel room has only its ID in the link.
  const needsLookup = room?.roomType === 'direct' || room?.roomType === 'live';
  const roomId = room?.room;
  const [looked, setLooked] = useState<{
    room: string;
    label: string | null;
  }>();

  useEffect(() => {
    if (!workspaceUrl || !link || !roomId || !needsLookup) return undefined;
    let isCurrent = true;
    void roomLabel(workspaceUrl, link, roomId).then(
      (label) => isCurrent && setLooked({ room: roomId, label })
    );
    return () => {
      isCurrent = false;
    };
  }, [workspaceUrl, link, roomId, needsLookup]);

  if (!link || !room) return undefined;
  const name = needsLookup
    ? (looked && looked.room === room.room ? looked.label : null) ||
      t(`agent.view.${room.roomType}`)
    : room.room;
  return {
    link,
    label: room.threadId ? t('agent.view.thread', { room: name }) : name,
  };
};

/** The open room or thread that goes with a message; the composer's chip removes it. */
export const OpenViewChip = ({
  view,
  onRemove,
}: {
  view: AgentPromptView;
  onRemove?: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <Chip
      title={onRemove ? `${t('agent.view.remove')}: ${view.link}` : view.link}
      onClick={onRemove}
      renderDismissSymbol={onRemove ? undefined : () => null}
    >
      <Box is='span' display='inline-flex' alignItems='center' gap={4}>
        <Icon name={viewIcon(view.link)} size='x16' />
        {view.label}
      </Box>
    </Chip>
  );
};
