import { css } from '@rocket.chat/css-in-js';
import {
  Box,
  Bubble,
  Button,
  ButtonGroup,
  Callout,
  MessageDivider,
  MessageToolbarItem,
} from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';
import {
  Fragment,
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import type {
  AgentEntry,
  AgentNote,
  AgentProvider,
} from '../../../agent/common';
import { AGENT_PROVIDER_NAMES } from '../../../agent/common';
import type { RootState } from '../../../store/rootReducer';
import { CopyButton } from './CopyButton';
import { cutTime } from './CutNotice';
import { EditPromptAction } from './EditPromptAction';
import type { FindRequest } from './FindInConversation';
import { FindInConversation } from './FindInConversation';
import { QuoteSelection, selectedAnswerText } from './QuoteSelection';
import { ShareRow } from './ShareRow';
import { ToolGroupRow } from './ToolGroupRow';
import { TranscriptRow } from './TranscriptRow';
import { WorkRow } from './WorkRow';
import { AgentAvatar } from './layout/AgentAvatar';
import { TranscriptMessage } from './layout/TranscriptMessage';
import { UserAvatar } from './layout/UserAvatar';
import type { TranscriptItem } from './transcript';
import { foldTurns, layoutMessages, withViewRooms } from './transcript';
import type { AccountUser } from './useAccountUser';
import { RealNamesContext } from './userMentions';
import { ConversationWorkspaceContext } from './workspaceLinks';

// A long note, such as one that names a prompt, shortens to the panel width instead of overflowing it.
const noteDivider = css`
  .rcx-message-divider__wrapper,
  .rcx-bubble__item {
    min-width: 0;
  }
  .rcx-bubble__item > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

// Within this distance of the end the view still counts as following the stream.
const FOLLOW_ZONE_PX = 48;

const distanceToEnd = (log: HTMLElement) =>
  log.scrollHeight - log.scrollTop - log.clientHeight;

/** The user selects text of the log, which a stream that is followed would carry out of view. */
const hasSelectionIn = (log: HTMLElement): boolean => {
  const selection = window.getSelection();
  return (
    !!selection && !selection.isCollapsed && log.contains(selection.anchorNode)
  );
};

// A key from the first ref keeps a row mounted when a turn folds or tool calls group around it.
const keyOf = (item: TranscriptItem, index: number): string => {
  if ('work' in item) {
    return `work-${item.work.length > 0 ? keyOf(item.work[0], index) : index}`;
  }
  if ('tools' in item) return `group-${item.tools[0].ref ?? index}`;
  return item.entry.ref ?? `row-${index}`;
};

type TranscriptLogProps = {
  conversationId: string | null;
  workspaceUrl: string | null;
  entries: AgentEntry[];
  /** The agent of the conversation, which writes its answers. */
  agent: AgentProvider;
  /** The user of the workspace's token, who writes the prompts. */
  user: AccountUser | null;
  /** The last turn still runs, so its work stays unfolded. */
  isWorking: boolean;
  respondingRequests: ReadonlySet<string>;
  onRespondToPermission: (requestId: string, optionId: string | null) => void;
  onReply: (text: string) => void;
  onError: (message: string) => void;
  /** Puts the last prompt back in the composer. */
  onEditPrompt: (entry: AgentEntry) => void;
  /** Continues the turn that the app closed during; absent when the switch is off or the user dismissed it. */
  onContinue?: () => void;
  /** Keeps the cut turn as it is and clears its notice. */
  onDismiss?: () => void;
  /** Sends the prompt of the last failed answer again; absent when the switch is off. */
  onRetry?: () => void;
  /** Opens the model picker, for a model that failed. */
  onChooseModel?: () => void;
  /** Cmd/Ctrl+F finds words in the conversation. */
  canFind?: boolean;
  /** False while the conversation is out of view, so the shortcut is not for it. */
  isShown?: boolean;
  /** The find that a list search asked for. */
  findRequest?: FindRequest | null;
  children?: ReactNode;
};

/** Follows a streaming answer until the reader scrolls up, and again once they return to the end. */
const TranscriptLogBody = ({
  conversationId,
  workspaceUrl,
  entries,
  agent,
  user,
  isWorking,
  respondingRequests,
  onRespondToPermission,
  onReply,
  onError,
  onEditPrompt,
  onContinue,
  onDismiss,
  onRetry,
  onChooseModel,
  canFind = false,
  isShown = true,
  findRequest = null,
  children,
}: TranscriptLogProps) => {
  const { t, i18n } = useTranslation();
  const canQuoteSelection = useSelector(
    ({ agentSettings }: RootState) => agentSettings.quoteSelection !== false
  );
  const scroller = useRef<HTMLDivElement>(null);
  const isFollowing = useRef(true);
  const shownHeight = useRef(0);
  // True while the reader is above the follow zone, so the jump control shows.
  const [isAway, setIsAway] = useState(false);
  // The answer whose room the user picks now.
  const [sharing, setSharing] = useState<AgentEntry['ref']>(null);
  const messages = useMemo(
    () => layoutMessages(foldTurns(withViewRooms(entries), isWorking)),
    [entries, isWorking]
  );

  useLayoutEffect(() => {
    isFollowing.current = true;
    setIsAway(false);
    setSharing(null);
  }, [conversationId]);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element || !isFollowing.current) return;
    if (canQuoteSelection && hasSelectionIn(element)) {
      setIsAway(distanceToEnd(element) > FOLLOW_ZONE_PX);
      return;
    }
    element.scrollTop = element.scrollHeight;
  }, [conversationId, entries, canQuoteSelection]);

  // A composer that grows takes room from the log, which must not hide the end of the answer.
  useEffect(() => {
    const element = scroller.current;
    if (!element) return undefined;
    shownHeight.current = element.clientHeight;
    const observer = new ResizeObserver(() => {
      shownHeight.current = element.clientHeight;
      if (!isFollowing.current) return;
      if (canQuoteSelection && hasSelectionIn(element)) return;
      element.scrollTop = element.scrollHeight;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [canQuoteSelection]);

  const renderItem = (item: TranscriptItem, index: number): ReactNode => {
    if ('work' in item) {
      return (
        <WorkRow key={keyOf(item, index)} ms={item.ms} failed={item.failed}>
          {item.work.map(renderItem)}
        </WorkRow>
      );
    }
    if ('tools' in item) {
      return <ToolGroupRow key={keyOf(item, index)} tools={item.tools} />;
    }
    const { ref, text } = item.entry;
    const isRetryable = canRetry && item.entry === lastEntry;
    return (
      <Fragment key={keyOf(item, index)}>
        <TranscriptRow
          entry={item.entry}
          agent={agent}
          conversationId={conversationId}
          respondingRequests={respondingRequests}
          onRespondToPermission={onRespondToPermission}
          onRetry={isRetryable ? onRetry : undefined}
          onChooseModel={isRetryable ? onChooseModel : undefined}
        />
        {ref !== null && ref === sharing && conversationId && workspaceUrl && (
          <ShareRow
            conversationId={conversationId}
            workspaceUrl={workspaceUrl}
            text={text}
            onError={onError}
            onClose={(isShared) => {
              setSharing(null);
              // The card comes at the end of the conversation.
              if (isShared) jumpToLatest();
            }}
          />
        )}
      </Fragment>
    );
  };

  const lastPrompt = entries.filter(({ kind }) => kind === 'user').pop();

  // A prompt and an answer can be copied; the last prompt can be sent again with changes,
  // and an answer can be quoted in the next prompt.
  const noteText = (note: AgentNote) => {
    if (note.type === 'modelChanged') {
      return t('agent.note.modelChanged', {
        from: note.from,
        to: note.to,
        interpolation: { escapeValue: false },
      });
    }
    if (note.type === 'stopped') {
      return note.sentNow
        ? t('agent.note.stoppedToSend', {
            prompt: note.sentNow,
            interpolation: { escapeValue: false },
          })
        : t('agent.note.stopped');
    }
    if (note.type === 'contextCleared') return t('agent.note.contextCleared');
    if (note.type === 'resumed') return t('agent.note.resumed', { count: 1 });
    // A note from before the app recorded the cause says only that the app closed.
    if (!note.cause || !note.at) return t('agent.note.interrupted');
    return t(
      note.cause === 'quit'
        ? 'agent.note.interruptedQuit'
        : 'agent.note.interruptedCrash',
      {
        time: cutTime(note.at, i18n.language),
        interpolation: { escapeValue: false },
      }
    );
  };
  // In a narrow panel a model change note shortens the old model, so the model that answers now stays readable.
  const noteLine = (note: AgentNote): ReactNode => {
    if (note.type !== 'modelChanged') return noteText(note);
    const parts = t('agent.note.modelChanged', {
      from: '\u0000from\u0000',
      to: '\u0000to\u0000',
      interpolation: { escapeValue: false },
    }).split('\u0000');
    return (
      <span style={{ display: 'flex', minWidth: 0 }}>
        {parts.map((part, index) => {
          if (index % 2 === 0) {
            return part ? (
              <span key={index} style={{ flexShrink: 0, whiteSpace: 'pre' }}>
                {part}
              </span>
            ) : null;
          }
          return part === 'from' ? (
            <span
              key={index}
              style={{
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {note.from}
            </span>
          ) : (
            <span key={index} style={{ flexShrink: 0 }}>
              {note.to}
            </span>
          );
        })}
      </span>
    );
  };
  // Only a cut turn that nothing came after can still be continued.
  const lastEntry = entries[entries.length - 1];
  // A run that the app started had more than its prompt row shows, so it is not sent again.
  const canRetry =
    !isWorking &&
    !!lastPrompt &&
    !(lastPrompt.data as { unattended?: boolean } | undefined)?.unattended;
  const canContinue =
    !isWorking &&
    lastEntry?.kind === 'note' &&
    (lastEntry.data as AgentNote | undefined)?.type === 'interrupted';

  // An open cut turn is a notice the user acts on; any other note is a line of history.
  const noteView = (entry: AgentEntry): ReactNode =>
    onContinue && canContinue && entry.ref === lastEntry.ref ? (
      <Box paddingInline={24} paddingBlock={8}>
        <Callout
          type='warning'
          // The short title fits a narrow panel; the full line is the first sentence below.
          title={t('agent.activity.cut')}
          actions={
            <ButtonGroup>
              {onDismiss && (
                <Button size='small' variant='secondary' onClick={onDismiss}>
                  {t('agent.note.dismiss')}
                </Button>
              )}
              <Button size='small' variant='primary' onClick={onContinue}>
                {t('agent.note.continue')}
              </Button>
            </ButtonGroup>
          }
        >
          <Box>{noteText(entry.data as AgentNote)}</Box>
          <Box>{t('agent.note.continueHint')}</Box>
        </Callout>
      </Box>
    ) : (
      <Box className={noteDivider}>
        <MessageDivider>
          <Bubble small secondary title={noteText(entry.data as AgentNote)}>
            {noteLine(entry.data as AgentNote)}
          </Bubble>
        </MessageDivider>
      </Box>
    );

  const actionsFor = (item: TranscriptItem): ReactNode => {
    if (!('entry' in item)) return undefined;
    const { kind, text } = item.entry;
    if (kind === 'user') {
      return (
        <>
          <CopyButton text={text} />
          {item.entry === lastPrompt && (
            <EditPromptAction
              isWorking={isWorking}
              onClick={() => onEditPrompt(item.entry)}
            />
          )}
        </>
      );
    }
    if (kind !== 'agent') return undefined;
    return (
      <>
        <CopyButton text={text} />
        <MessageToolbarItem
          icon='reply'
          title={t('agent.reply')}
          aria-label={t('agent.reply')}
          onClick={({ currentTarget }) =>
            onReply(
              (canQuoteSelection &&
                selectedAnswerText(
                  currentTarget
                    .closest('.rcx-message')
                    ?.querySelector<HTMLElement>('[data-agent-answer]')
                )) ||
                text
            )
          }
        />
        <MessageToolbarItem
          icon='arrow-forward'
          title={t('agent.share.action')}
          aria-label={t('agent.share.action')}
          // A card that comes during a turn would split the answer that streams.
          disabled={isWorking}
          onClick={() => setSharing(item.entry.ref)}
        />
      </>
    );
  };

  const handleScroll = () => {
    const element = scroller.current;
    // A new height also scrolls the log; the reader did not.
    if (!element || element.clientHeight !== shownHeight.current) return;
    checkFollowing();
  };

  const checkFollowing = () => {
    const element = scroller.current;
    if (!element) return;
    const distance = distanceToEnd(element);
    isFollowing.current = distance <= FOLLOW_ZONE_PX;
    setIsAway(distance > FOLLOW_ZONE_PX);
  };

  // A click returns the view to the end, and the stream is followed again.
  const jumpToLatest = () => {
    const element = scroller.current;
    if (!element) return;
    // A selection left in the log would hold the view again.
    if (hasSelectionIn(element)) window.getSelection()?.removeAllRanges();
    isFollowing.current = true;
    setIsAway(false);
    element.scrollTop = element.scrollHeight;
  };

  const agentName = AGENT_PROVIDER_NAMES[agent];

  return (
    <Box
      display='flex'
      flexDirection='column'
      flexGrow={1}
      position='relative'
      // The find bar must not rise above the list that covers the conversation.
      style={{ minHeight: 0, isolation: 'isolate' }}
      data-agent-find={canFind && isShown ? '' : undefined}
    >
      {canFind && (
        <FindInConversation
          key={conversationId}
          scroller={scroller}
          request={findRequest}
          onReveal={checkFollowing}
        />
      )}
      <Box
        ref={scroller}
        onScroll={handleScroll}
        role='log'
        aria-live='polite'
        flexGrow={1}
        style={{ overflowY: 'auto', minHeight: 0 }}
      >
        <Box display='flex' flexDirection='column' paddingBlock={8}>
          <ConversationWorkspaceContext.Provider value={workspaceUrl}>
            <RealNamesContext.Provider value={user?.realNames ?? false}>
              {messages.map(
                ({ item, author, createdAt, startsDay, sequential }, index) => (
                  <Box
                    key={keyOf(item, index)}
                    display='flex'
                    flexDirection='column'
                    // Each author's messages read as one group.
                    paddingBlockStart={sequential || startsDay ? undefined : 8}
                  >
                    {startsDay && (
                      <MessageDivider>
                        <Bubble small secondary>
                          {new Date(createdAt).toLocaleDateString(
                            i18n.language,
                            {
                              dateStyle: 'medium',
                            }
                          )}
                        </Bubble>
                      </MessageDivider>
                    )}
                    {author === 'note' && 'entry' in item ? (
                      noteView(item.entry)
                    ) : (
                      <TranscriptMessage
                        avatar={
                          author === 'user' ? (
                            <UserAvatar url={user?.avatar} />
                          ) : (
                            <AgentAvatar provider={agent} size='x20' />
                          )
                        }
                        name={
                          author === 'user'
                            ? user?.name ?? user?.username
                            : agentName
                        }
                        // As in a room: the username follows a full name.
                        username={
                          author === 'user' && user?.realNames && user.name
                            ? user.username
                            : undefined
                        }
                        role={author === 'agent' ? t('agent.title') : undefined}
                        createdAt={createdAt}
                        sequential={sequential}
                        actions={actionsFor(item)}
                      >
                        {renderItem(item, index)}
                      </TranscriptMessage>
                    )}
                  </Box>
                )
              )}
            </RealNamesContext.Provider>
          </ConversationWorkspaceContext.Provider>
          {children}
        </Box>
      </Box>
      {isAway && sharing === null && (
        <Box
          position='absolute'
          style={{
            bottom: 16,
            left: '50%',
            transform: 'translateX(-50%)',
          }}
        >
          <Bubble icon='arrow-down' onClick={jumpToLatest}>
            {t('agent.jumpToLatest')}
          </Bubble>
        </Box>
      )}
      {canQuoteSelection && isShown && (
        <QuoteSelection key={conversationId} onQuote={onReply} />
      )}
    </Box>
  );
};

// The view renders on each key press and each second of a turn; a long log takes too long for that.
export const TranscriptLog = memo(TranscriptLogBody);
