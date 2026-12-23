import { css } from '@rocket.chat/css-in-js';
import { Box, Chip, Icon, IconButton, Palette } from '@rocket.chat/fuselage';
import type { ComponentProps } from 'react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import type { AgentPromptView, ParsedLink } from '../../../agent/common';
import { parseWorkspaceLink, viewLinkOf } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import type { RootState } from '../../../store/rootReducer';

type IconName = ComponentProps<typeof Icon>['name'];

// The included room uses the primary "on" color of a selected button, so it reads as
// going with the message.
const includedStyle = css`
  background-color: var(--rcx-color-button-background-primary-default, #095ad2);
  color: var(--rcx-color-button-font-on-primary, #fff);
`;

// A removed room is outlined, not filled, so it reads as left out of the message.
const removedStyle = css`
  & > .rcx-chip {
    min-width: 0;
    background-color: transparent;
    box-shadow: inset 0 0 0 1px ${Palette.stroke['stroke-light']};
    color: ${Palette.text['font-hint']};
  }
`;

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
  const isRemoved = !!view && view.link === removedLink;
  return {
    view: isRemoved ? undefined : view,
    /** The open room after the user removed it, so the composer can offer it again. */
    removedView: isRemoved ? view : undefined,
    removeView: () => setRemovedLink(view?.link ?? null),
    restoreView: () => setRemovedLink(null),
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

/** The room of an open room or thread, with the name its chip shows. */
export const useRoomOfView = (workspaceUrl: string, view: AgentPromptView) =>
  useViewOf(workspaceUrl, view.link.replace(/\/thread\/[^/]+$/, ''));

/**
 * The open room or thread that goes with a message. With `onRemove` it is included and
 * its cross removes it; with `onAdd` it shows a removed room, dimmed, and adds it back.
 * With neither, it shows the room that went with a sent message.
 */
export const OpenViewChip = ({
  view,
  onRemove,
  onAdd,
}: {
  view: AgentPromptView;
  onRemove?: () => void;
  onAdd?: () => void;
}) => {
  const { t } = useTranslation();
  // No margin and no inline box, so the chip stays as tall as a small button. A long
  // name ends in an ellipsis on one line.
  const content = (
    <Box
      is='span'
      display='flex'
      alignItems='center'
      gap={4}
      margin={0}
      minWidth={0}
    >
      {onAdd && <Icon name='plus' size='x16' />}
      <Icon name={viewIcon(view.link)} size='x16' />
      <Box is='span' withTruncatedText>
        {view.label}
      </Box>
    </Box>
  );

  if (onRemove) {
    return (
      <Box
        className={includedStyle}
        display='flex'
        alignItems='center'
        gap={4}
        minWidth={0}
        height={28}
        paddingInlineStart={8}
        paddingInlineEnd={4}
        borderRadius='medium'
        fontScale='p2'
        title={view.link}
      >
        {content}
        <IconButton
          variant='primary'
          size='tiny'
          icon='cross'
          title={t('agent.view.remove')}
          aria-label={`${t('agent.view.remove')}: ${view.label}`}
          onClick={onRemove}
        />
      </Box>
    );
  }

  if (onAdd) {
    return (
      <Box display='flex' minWidth={0} className={removedStyle}>
        <Chip
          title={t('agent.view.add')}
          aria-label={`${t('agent.view.add')}: ${view.label}`}
          onClick={onAdd}
          renderDismissSymbol={() => null}
        >
          {content}
        </Chip>
      </Box>
    );
  }

  return (
    <Chip title={view.link} renderDismissSymbol={() => null}>
      {content}
    </Chip>
  );
};
