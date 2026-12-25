import { Box, Button, ButtonGroup, Divider, Icon } from '@rocket.chat/fuselage';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentPromptView } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import { useRoomOfView, viewIcon } from './OpenView';
import { errorMessage } from './errorMessage';

/**
 * Saves the text of the instructions editor as the default of the open room, which new
 * conversations started there begin with. The text of the open conversation does not change.
 */
export const RoomInstructions = ({
  workspaceUrl,
  view,
  text,
  onError,
}: {
  workspaceUrl: string;
  /** The room or thread open in the workspace view. */
  view: AgentPromptView;
  text: string;
  onError: (message: string) => void;
}) => {
  const { t } = useTranslation();
  const titleId = useId();
  const room = useRoomOfView(workspaceUrl, view);
  const link = room?.link;
  // Undefined while a request runs, so a click cannot cross it.
  const [saved, setSaved] = useState<{ link: string; text: string | null }>();
  const current = saved && saved.link === link ? saved.text : undefined;

  useEffect(() => {
    if (!link) return undefined;
    let isCurrent = true;
    invoke('agent/room-instructions', workspaceUrl, link)
      .catch((caught) => {
        if (isCurrent) onError(errorMessage(caught));
        return null;
      })
      .then((value) => isCurrent && setSaved({ link, text: value }));
    return () => {
      isCurrent = false;
    };
  }, [workspaceUrl, link, onError]);

  if (!room || !link) return null;

  const save = (value: string) => {
    setSaved(undefined);
    invoke('agent/set-room-instructions', workspaceUrl, link, value)
      .catch((caught) => {
        onError(errorMessage(caught));
        return current ?? null;
      })
      .then((next) =>
        // The user can have opened another room, whose default is loaded by now.
        setSaved((was) =>
          was && was.link !== link ? was : { link, text: next }
        )
      );
  };

  return (
    <Box role='group' aria-labelledby={titleId} data-qa='agent-room-default'>
      <Divider />
      <Box id={titleId} fontScale='p2b' color='default'>
        {t('agent.instructions.room.title')}
      </Box>
      {/* Its own element, so a room name cannot pass for words of the app. */}
      <Box
        display='flex'
        alignItems='center'
        gap={4}
        minWidth={0}
        fontScale='p2'
        color='default'
        title={room.label}
      >
        <Icon name={viewIcon(link)} size='x16' />
        <Box is='bdi' withTruncatedText>
          {room.label}
        </Box>
      </Box>
      <Box fontScale='c1' color='hint' marginBlock={4}>
        {t(
          current
            ? 'agent.instructions.room.saved'
            : 'agent.instructions.room.description'
        )}
      </Box>
      {current && (
        <Box
          fontScale='c1'
          color='default'
          marginBlock={4}
          style={{
            maxHeight: 64,
            overflowY: 'auto',
            whiteSpace: 'pre-wrap',
            overflowWrap: 'anywhere',
          }}
        >
          {current}
        </Box>
      )}
      <ButtonGroup align='end'>
        {current && (
          <Button
            size='small'
            variant='secondary-danger'
            onClick={() => save('')}
          >
            {t('agent.instructions.room.remove')}
          </Button>
        )}
        <Button
          size='small'
          variant='secondary'
          disabled={
            current === undefined || !text.trim() || text.trim() === current
          }
          onClick={() => save(text)}
        >
          {t('agent.instructions.room.save')}
        </Button>
      </ButtonGroup>
    </Box>
  );
};
