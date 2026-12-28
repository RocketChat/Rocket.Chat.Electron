import { Box, Chip, Icon } from '@rocket.chat/fuselage';
import type { TFunction } from 'i18next';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import type { AgentMessagePreview, ParsedLink } from '../../../agent/common';
import { plainLine, previewOf } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import type { RootState } from '../../../store/rootReducer';
import { useRoomOfView } from './OpenView';

// A workspace allows about ten reads of a message a minute by default, and the agent needs them too.
const FAILURE_KEPT_MS = 60_000;

// shortcut: a message edited or deleted later keeps its first text here until the panel reloads; give the entries an age if that matters.
const previews = new Map<string, Promise<AgentMessagePreview | null>>();

const loadPreview = (userId: string, workspaceUrl: string, link: string) => {
  // Another user of the same workspace can have no access to the message.
  const key = `${userId}\n${link}`;
  let preview = previews.get(key);
  if (!preview) {
    preview = invoke('agent/message-preview', workspaceUrl, link).catch(
      () => null
    );
    previews.set(key, preview);
    void preview.then((value) => {
      if (!value) setTimeout(() => previews.delete(key), FAILURE_KEPT_MS);
    });
  }
  return preview;
};

/** The message of a link, read once the element is on screen; null until then and when it cannot be read. */
const useMessagePreview = (workspaceUrl: string, link: string) => {
  const userId = useSelector(
    ({ servers }: RootState) =>
      servers.find(({ url }) => url === workspaceUrl)?.agentCredentials?.userId
  );
  const [preview, setPreview] = useState<AgentMessagePreview | null>(null);
  const attach = useCallback(
    (element: HTMLElement | null) => {
      setPreview(null);
      if (!element || !userId) return undefined;
      let isCurrent = true;
      const observer = new IntersectionObserver((entries) => {
        if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
        observer.disconnect();
        void loadPreview(userId, workspaceUrl, link).then(
          (value) => isCurrent && setPreview(value)
        );
      });
      observer.observe(element);
      return () => {
        isCurrent = false;
        observer.disconnect();
      };
    },
    [userId, workspaceUrl, link]
  );
  return { preview, attach };
};

/** The name, the tooltip and the click of a link's chip, which takes the link out when there is an `onRemove`. */
export const linkChipProps = (
  t: TFunction,
  { label, title }: { label: string; title: string },
  onRemove?: () => void
) => {
  if (!onRemove)
    return { 'aria-label': label, title, 'renderDismissSymbol': () => null };
  const remove = t('agent.removeLink');
  return {
    'aria-label': `${remove}: ${label}`,
    'title': `${remove}: ${title}`,
    'onClick': onRemove,
  };
};

/** The chip of a link to a message: its author and first words, or the room when it cannot be read. */
export const MessageChip = ({
  link,
  workspaceUrl,
  roomType,
  onRemove,
}: {
  link: string;
  workspaceUrl: string;
  roomType: ParsedLink['roomType'];
  onRemove?: () => void;
}) => {
  const { t } = useTranslation();
  const { preview, attach } = useMessagePreview(workspaceUrl, link);
  const name = plainLine(
    useRoomOfView(workspaceUrl, { link, label: '' })?.label ?? ''
  );
  // As the chips of an answer write it.
  const room =
    roomType === 'channel' || roomType === 'group' ? `#${name}` : name;
  const text =
    preview?.text ??
    t(`agent.linkChip.${preview?.isEncrypted ? 'encrypted' : 'attachment'}`);
  // The composer renders on each key, and a message can be long.
  const firstWords = useMemo(() => previewOf(text) || text, [text]);
  const fallback =
    roomType === 'direct'
      ? t('agent.linkChip.direct.message')
      : t('agent.linkChip.message', { room });

  const shown = preview
    ? {
        label: `${preview.author}: ${firstWords}`,
        // The username tells apart two people with one name.
        title: `${preview.author} (@${preview.username}) · ${room}\n${text}`,
      }
    : { label: fallback, title: `${fallback}\n${link}` };

  return (
    <Chip {...linkChipProps(t, shown, onRemove)}>
      {/* No margin, so the chip stays as tall as the chip of a room. */}
      <Box
        ref={attach}
        is='span'
        display='flex'
        alignItems='center'
        gap={4}
        margin={0}
        minWidth={0}
      >
        <Icon name='message' size='x16' />
        {preview ? (
          <>
            {/* Each in its own direction, so neither can move or imitate the other. */}
            <Box
              is='bdi'
              withTruncatedText
              flexShrink={0}
              maxWidth={160}
              fontWeight='bold'
            >
              {preview.author}:
            </Box>
            <Box is='bdi' withTruncatedText>
              {firstWords}
            </Box>
          </>
        ) : (
          <Box is='span' withTruncatedText>
            {fallback}
          </Box>
        )}
      </Box>
    </Chip>
  );
};
