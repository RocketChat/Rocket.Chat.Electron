import {
  Box,
  Button,
  ButtonGroup,
  Icon,
  MessageBody,
} from '@rocket.chat/fuselage';
import { clipboard } from 'electron';
import type { ComponentProps } from 'react';
import { useContext, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import type {
  AgentDraftMode,
  AgentEntry,
  AgentProposal,
} from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import type { RootState } from '../../../store/rootReducer';
import { useCopiedFeedback } from '../../windowChrome/useCopiedFeedback';
import { AgentMarkdown } from './AgentMarkdown';
import { CardTextArea } from './CardTextArea';
import { SendLaterPicker } from './SendLaterPicker';
import { hiddenLinksOf } from './hiddenLinks';
import { scheduledTime } from './scheduledTime';
import { Hour12Context } from './useAccountUser';
import { useUndoableSend } from './useUndoableSend';
import { useUnsentEdit } from './useUnsentEdit';
import { ConversationWorkspaceContext } from './workspaceLinks';

type IconName = ComponentProps<typeof Icon>['name'];

const ROOM_ICONS: Record<string, IconName> = {
  c: 'hash',
  p: 'hashtag-lock',
  d: 'at',
  l: 'headset',
};

const proposalIdOf = (ref: string | null) =>
  ref?.startsWith('proposal:') ? ref.slice('proposal:'.length) : null;

/** A message the agent wrote for a room: only the user's click sends it or keeps it as a draft. */
export const ProposalRow = ({
  entry,
  conversationId,
}: {
  entry: AgentEntry;
  conversationId: string | null;
}) => {
  const { t, i18n } = useTranslation();
  const hour12 = useContext(Hour12Context);
  const isSendLaterOn = useSelector(
    ({ agentSettings }: RootState) => agentSettings.sendLater ?? true
  );
  const proposal = entry.data as AgentProposal;
  const proposalId = proposalIdOf(entry.ref);
  const [isEditing, setIsEditing] = useState(false);
  const [conflict, setConflict] = useState<string | null>(null);
  const [hasCopied, acknowledgeCopy] = useCopiedFeedback(t('agent.copied'));
  const [isPickerOpen, setIsPickingTime] = useState(false);
  const isPickingTime = isSendLaterOn && isPickerOpen;
  const isScheduled = isSendLaterOn && proposal.status === 'scheduled';
  const returnsFocus = useRef(false);
  const isOpen =
    (proposal.status === 'proposed' ||
      proposal.status === 'failed' ||
      (proposal.status === 'scheduled' && !isScheduled)) &&
    proposalId !== null &&
    conversationId !== null;
  const isBusy = proposal.status === 'sending' || proposal.status === 'saving';
  // A kept draft stays on the card, so the user can keep it again with no new agent turn.
  const canDraftAgain =
    proposal.status === 'draft' &&
    proposalId !== null &&
    conversationId !== null;
  const edit = useUnsentEdit(conversationId, entry.ref, proposal.text);
  // A message that went out, also from the other agent window, shows as it went.
  const text = isOpen ? edit.text : proposal.text;

  const workspaceUrl = useContext(ConversationWorkspaceContext);
  // The text area shows the message as it is written, with its addresses.
  const isTextShown = isOpen && isEditing;
  const hiddenLinks = isTextShown ? [] : hiddenLinksOf(text, workspaceUrl);

  const undoable = useUndoableSend((value) => {
    if (conversationId === null || proposalId === null) return;
    // The card shows the stored result, also when the app refuses the send.
    invoke('agent/send-proposal', conversationId, proposalId, value)
      .then(() => edit.dropEdit(value))
      .catch(() => undefined);
  });

  const send = () => {
    if (!isOpen) return;
    setIsEditing(false);
    undoable.start(text);
  };

  const keepDraft = async (mode: AgentDraftMode) => {
    if (!isOpen && !canDraftAgain) return;
    setIsEditing(false);
    setConflict(null);
    try {
      const answer = await invoke(
        'agent/draft-proposal',
        conversationId,
        proposalId,
        text,
        mode
      );
      edit.dropEdit(text);
      if (answer) setConflict(answer.conflict);
    } catch {
      // The card shows the stored result.
    }
  };

  const closePicker = () => {
    returnsFocus.current = isPickerOpen;
    setIsPickingTime(false);
  };

  /** Gives the focus back to the button that opened the picker, which is not on the card while the picker is open. */
  const takeFocusBack = (button: HTMLElement | null) => {
    if (!button || !returnsFocus.current) return;
    returnsFocus.current = false;
    button.focus();
  };

  const schedule = (sendAt: number | null) => {
    if (conversationId === null || proposalId === null) return;
    invoke('agent/schedule-proposal', conversationId, proposalId, text, sendAt)
      .then(() => {
        closePicker();
        setIsEditing(false);
        edit.dropEdit(text);
      })
      // The card shows the stored result.
      .catch(() => undefined);
  };

  const copy = () => {
    clipboard.writeText(text);
    acknowledgeCopy();
  };

  const openLink = () => {
    if (proposal.link) void invoke('agent/open-link', proposal.link);
  };

  const statusText = undoable.isPending
    ? t('agent.proposal.sendPending')
    : {
        proposed: null,
        failed: null,
        scheduled: t('agent.proposal.scheduled', {
          time: scheduledTime(proposal.sendAt ?? 0, i18n.language, hour12),
        }),
        sending: t('agent.proposal.sending'),
        saving: t('agent.proposal.saving'),
        sent: proposal.byAgent
          ? t('agent.proposal.sentByAgent')
          : t('agent.proposal.sent'),
        draft: proposal.byAgent
          ? t('agent.proposal.draftByAgent')
          : t('agent.proposal.draft'),
      }[proposal.status];

  return (
    <Box
      display='flex'
      flexDirection='column'
      gap={8}
      paddingInline={12}
      paddingBlock={8}
      borderWidth='default'
      borderColor='extra-light'
      borderRadius='medium'
      aria-label={t('agent.proposal.label', { room: proposal.room.name })}
    >
      <Box
        display='flex'
        alignItems='center'
        gap={6}
        fontScale='c1'
        color='hint'
        minWidth={0}
      >
        <Icon name={ROOM_ICONS[proposal.room.type] ?? 'hash'} size='x16' />
        <Box fontScale='c2' color='default' withTruncatedText>
          {proposal.room.name}
        </Box>
        {proposal.thread !== undefined && (
          <Box withTruncatedText>
            {t('agent.proposal.inThread', {
              thread: proposal.thread || t('agent.proposal.thread'),
            })}
          </Box>
        )}
      </Box>

      {isTextShown ? (
        // In a row the text area takes the full width of the card, and it grows with the text.
        <Box display='flex'>
          <CardTextArea
            value={text}
            maxHeight='50vh'
            autoFocus
            aria-label={t('agent.proposal.edit')}
            onChange={(event) => edit.setText(event.currentTarget.value)}
          />
        </Box>
      ) : (
        <MessageBody>
          <AgentMarkdown text={text} conversationId={conversationId} />
        </MessageBody>
      )}

      {hiddenLinks.length > 0 && (
        <Box fontScale='c1' color='default' role='note'>
          {t('agent.proposal.links')}
          {hiddenLinks.map((link) => (
            <Box key={link} color='hint' style={{ overflowWrap: 'anywhere' }}>
              {link}
            </Box>
          ))}
        </Box>
      )}

      {proposal.status === 'failed' && proposal.error && (
        <Box fontScale='c1' color='danger' role='alert'>
          {proposal.error}
        </Box>
      )}

      {isSendLaterOn &&
        proposal.status === 'proposed' &&
        proposal.sendAt !== undefined && (
          <Box fontScale='c1' color='danger' role='alert'>
            {t('agent.proposal.missed', {
              time: scheduledTime(proposal.sendAt, i18n.language, hour12),
            })}
          </Box>
        )}

      {conflict !== null && (
        <Box display='flex' flexDirection='column' gap={6}>
          <Box fontScale='c1' color='default'>
            {t('agent.proposal.conflict')}
          </Box>
          <Box
            fontScale='c1'
            color='hint'
            style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
          >
            {conflict}
          </Box>
          <ButtonGroup wrap>
            <Button size='small' onClick={() => keepDraft('both')}>
              {t('agent.proposal.keepBoth')}
            </Button>
            <Button
              size='small'
              variant='secondary-danger'
              onClick={() => keepDraft('replace')}
            >
              {t('agent.proposal.replace')}
            </Button>
            <Button
              size='small'
              variant='secondary'
              onClick={() => setConflict(null)}
            >
              {t('agent.proposal.cancel')}
            </Button>
          </ButtonGroup>
        </Box>
      )}

      {(isOpen || isScheduled) && isPickingTime && !undoable.isPending && (
        <SendLaterPicker
          current={isScheduled ? proposal.sendAt : undefined}
          disabled={!text.trim()}
          onSchedule={schedule}
          onClose={closePicker}
        />
      )}

      {isOpen && conflict === null && !isPickingTime && !undoable.isPending ? (
        <ButtonGroup wrap>
          <Button
            size='small'
            variant='primary'
            disabled={!text.trim()}
            onClick={send}
          >
            {t('agent.proposal.send')}
          </Button>
          {isSendLaterOn && (
            <Button
              ref={takeFocusBack}
              size='small'
              variant='secondary'
              disabled={!text.trim()}
              onClick={() => setIsPickingTime(true)}
            >
              {t('agent.proposal.sendLater')}
            </Button>
          )}
          <Button
            size='small'
            variant='secondary'
            onClick={() => setIsEditing((editing) => !editing)}
          >
            {isEditing ? t('agent.proposal.done') : t('agent.proposal.edit')}
          </Button>
          <Button
            size='small'
            variant='secondary'
            disabled={!text.trim()}
            onClick={() => keepDraft('ask')}
          >
            {t('agent.proposal.saveDraft')}
          </Button>
          <Button size='small' variant='secondary' onClick={copy}>
            {hasCopied ? t('agent.copied') : t('agent.copy')}
          </Button>
        </ButtonGroup>
      ) : (
        statusText && (
          <Box
            display='flex'
            // On a narrow card the buttons go under the time, so their text is not cut.
            flexWrap={isScheduled ? 'wrap' : undefined}
            alignItems='center'
            gap={8}
            fontScale='c1'
            color='hint'
            aria-busy={isBusy}
          >
            {statusText}
            {undoable.isPending && (
              <Button size='small' variant='secondary' onClick={undoable.undo}>
                {t('agent.proposal.undo')}
              </Button>
            )}
            {isScheduled && !isPickingTime && (
              <>
                <Button
                  ref={takeFocusBack}
                  size='small'
                  variant='secondary'
                  onClick={() => setIsPickingTime(true)}
                >
                  {t('agent.proposal.changeTime')}
                </Button>
                <Button
                  size='small'
                  variant='secondary'
                  onClick={() => schedule(null)}
                >
                  {t('agent.proposal.cancel')}
                </Button>
              </>
            )}
            {proposal.link && !isBusy && (
              <Button size='small' variant='secondary' onClick={openLink}>
                {proposal.status === 'sent'
                  ? t('agent.proposal.openMessage')
                  : t('agent.proposal.openRoom')}
              </Button>
            )}
            {canDraftAgain && conflict === null && (
              <Button
                size='small'
                variant='secondary'
                onClick={() => keepDraft('ask')}
              >
                {t('agent.proposal.saveDraftAgain')}
              </Button>
            )}
            {(proposal.status === 'draft' || proposal.status === 'sent') && (
              <Button size='small' variant='secondary' onClick={copy}>
                {hasCopied ? t('agent.copied') : t('agent.copy')}
              </Button>
            )}
          </Box>
        )
      )}
    </Box>
  );
};
