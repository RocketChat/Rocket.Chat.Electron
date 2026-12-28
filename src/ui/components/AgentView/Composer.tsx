import { Box, Chip, IconButton } from '@rocket.chat/fuselage';
import type {
  ChangeEvent,
  ClipboardEvent,
  CSSProperties,
  Dispatch,
  DragEvent,
  KeyboardEvent,
  ReactNode,
  RefObject,
  SetStateAction,
  SyntheticEvent,
} from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type {
  AgentConfigOption,
  AgentMention,
  AgentMessageTools,
  AgentPromptView,
  AgentProvider,
  AgentProviderStatus,
  AgentRuntimeMode,
  AgentSkill,
} from '../../../agent/common';
import { MAX_PROMPT_IMAGES } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import {
  MessageComposer,
  MessageComposerAction,
  MessageComposerFile,
  MessageComposerFileGroup,
  MessageComposerInput,
  MessageComposerToolbar,
  MessageComposerToolbarActions,
  MessageComposerToolbarSubmit,
} from '../../../vendor/rocketchat/ui-composer/MessageComposer';
import { ConfigMenu } from './ConfigMenu';
import { ImageViewer } from './ImageViewer';
import { LinkChip } from './LinkChip';
import type { MentionTrigger } from './MentionPopup';
import { MentionPopup, mentionText, useMentionPopup } from './MentionPopup';
import { OpenViewChip } from './OpenView';
import { QueuedPrompts } from './QueuedPrompts';
import type { QueuedPrompt } from './QueuedPrompts';
import { RuntimeModeMenu } from './RuntimeModeMenu';
import { SkillPopup, textWithSkillName, useSkillPopup } from './SkillPopup';
import { imageFiles, readAttachment } from './attachments';

// Core grows its input with a script and clears the textarea background in a global reset; the web client has both, the desktop does not.
const inputStyle: CSSProperties = {
  fieldSizing: 'content',
  backgroundColor: 'transparent',
  whiteSpace: 'pre-wrap',
  wordBreak: 'normal',
  overflowWrap: 'anywhere',
};

// The image type of a data URL, which the attachment shows like core shows a file extension.
const imageFormat = (src: string) =>
  /^data:image\/([\w.+-]+)/.exec(src)?.[1] ?? '';

type ComposerProps = {
  text: string;
  onTextChange: (text: string) => void;
  /** What the agent suggests as the next message, which Tab puts in an empty composer. */
  suggestion: string | null | undefined;
  /** The last prompt of the open conversation, which ArrowUp puts back in an empty composer. */
  lastPrompt: string | null;
  links: string[];
  onRemoveLink: (link: string) => void;
  /** The room or thread open in the workspace view, which goes with the message. */
  view: AgentPromptView | undefined;
  onRemoveView: () => void;
  /** The open room after the user removed it; its chip adds it back. */
  removedView: AgentPromptView | undefined;
  onRestoreView: () => void;
  quote: string | null;
  onRemoveQuote: () => void;
  images: string[];
  onImagesChange: Dispatch<SetStateAction<string[]>>;
  provider: AgentProvider;
  providerStatuses: AgentProviderStatus[];
  /** A started conversation stays with its agent. */
  isProviderLocked: boolean;
  conversationId: string | null;
  onProviderChange: (provider: AgentProvider) => void;
  runtimeMode: AgentRuntimeMode;
  onRuntimeModeChange: (mode: AgentRuntimeMode) => void;
  /** The tools this conversation's agent can use by itself to save or send a message. */
  messageTools: AgentMessageTools;
  onMessageToolsChange: (tools: AgentMessageTools) => void;
  /** The model, effort and speed of each agent; undefined while the agent is asked. */
  configs: Record<AgentProvider, AgentConfigOption[] | undefined>;
  onConfigChange: (
    provider: AgentProvider,
    configId: string,
    value: string
  ) => void;
  onError: (message: string) => void;
  onMention: (mention: AgentMention) => void;
  workspaceUrl: string | null;
  isWorking: boolean;
  /** Whether Send stays on during an answer and queues the prompt. */
  canQueue: boolean;
  /** Whether the text answers the agent's waiting question; Send then answers it. */
  answersQuestion?: boolean;
  queued: QueuedPrompt[];
  /** Whether a stop holds the queue until Resume queue or the next Send. */
  queuePaused?: boolean;
  onResumeQueue?: () => void;
  /** Takes a queued prompt out of the queue and back into the composer. */
  onEditQueued: (id: string) => void;
  /** The queued prompt that the composer holds now. */
  editingQueued?: string | null;
  onCancelEditQueued?: () => void;
  onMoveQueued?: (id: string, by: -1 | 1) => void;
  onRemoveQueued: (id: string) => void;
  onSendNowQueued?: (id: string) => void;
  disabled: boolean;
  onSend: () => void;
  onStop: () => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  modelButtonRef: RefObject<HTMLButtonElement | null>;
  /** The context meter, beside Send where the header has no room for it. */
  meter?: ReactNode;
};

const hasContent = (
  text: string,
  links: string[],
  quote: string | null,
  images: string[]
) => text.trim() !== '' || links.length > 0 || !!quote || images.length > 0;

// During an answer, Send puts the prompt in the queue; a waiting question takes it as its answer.
const sendLabelOf = (
  answersQuestion: boolean | undefined,
  isWorking: boolean
) => {
  if (answersQuestion) return 'agent.question.answer';
  return isWorking ? 'agent.queue.add' : 'agent.send';
};

export const Composer = ({
  text,
  onTextChange,
  suggestion,
  lastPrompt,
  links,
  onRemoveLink,
  view,
  onRemoveView,
  removedView,
  onRestoreView,
  quote,
  onRemoveQuote,
  images,
  onImagesChange,
  provider,
  providerStatuses,
  isProviderLocked,
  conversationId,
  onProviderChange,
  runtimeMode,
  onRuntimeModeChange,
  messageTools,
  onMessageToolsChange,
  configs,
  onConfigChange,
  onError,
  onMention,
  workspaceUrl,
  isWorking: isBusy,
  answersQuestion,
  canQueue,
  queued,
  queuePaused = false,
  onResumeQueue,
  onEditQueued,
  editingQueued = null,
  onCancelEditQueued,
  onMoveQueued,
  onRemoveQueued,
  onSendNowQueued,
  disabled,
  onSend,
  onStop,
  inputRef,
  modelButtonRef,
  meter,
}: ComposerProps) => {
  const { t } = useTranslation();
  const fileInput = useRef<HTMLInputElement>(null);
  const [caret, setCaret] = useState(0);
  const pendingCaret = useRef<number | null>(null);
  // The text ArrowUp put back, until the user changes it; ArrowDown then empties the composer.
  const recalled = useRef<string | null>(null);
  const imageCount = useRef(images.length);
  imageCount.current = images.length;
  const [viewing, setViewing] = useState<number | null>(null);
  // An image removed while it shows closes the viewer, so a later image does not reopen it.
  if (viewing !== null && viewing >= images.length) setViewing(null);
  const caption = (index: number) =>
    t('agent.attachment.caption', { index: index + 1 });

  // Like the workspace composer: the picked name replaces what was typed after `@` or `#`.
  const selectMention = (mention: AgentMention, trigger: MentionTrigger) => {
    const inserted = `${mentionText(mention)} `;
    onTextChange(text.slice(0, trigger.start) + inserted + text.slice(caret));
    onMention(mention);
    pendingCaret.current = trigger.start + inserted.length;
  };
  const mentions = useMentionPopup({
    workspaceUrl: disabled ? null : workspaceUrl,
    text,
    caret,
    onSelect: selectMention,
  });
  const selectSkill = ({ name }: AgentSkill) => {
    onTextChange(textWithSkillName(text, name));
    pendingCaret.current = name.length + 2;
  };
  const skills = useSkillPopup({
    text,
    caret,
    disabled,
    conversationId,
    onSelect: selectSkill,
  });
  // A text that starts with `/` has no mention at the caret, so at most one list is open.
  const openPopup =
    (skills.isOpen && skills) || (mentions.trigger && mentions) || null;

  useLayoutEffect(() => {
    const position = pendingCaret.current;
    if (position === null) return;
    pendingCaret.current = null;
    inputRef.current?.setSelectionRange(position, position);
    setCaret(position);
  }, [text, inputRef]);
  // A question that waits takes the composer's text as its answer.
  const isWorking = isBusy && answersQuestion !== true;
  const canSend =
    !disabled &&
    (!isWorking || canQueue) &&
    hasContent(text, links, quote, images);
  // During an answer, Send puts the prompt in the queue.
  const sendLabel = sendLabelOf(answersQuestion, isWorking);

  const attach = async (files: File[]) => {
    const room = MAX_PROMPT_IMAGES - images.length;
    const read = await Promise.allSettled(
      files.slice(0, Math.max(0, room)).map(readAttachment)
    );
    if (read.some(({ status }) => status === 'rejected')) {
      onError(t('agent.attachment.unreadable'));
    }
    const added = read.flatMap((result) =>
      result.status === 'fulfilled' ? [result.value] : []
    );
    // Another attach can finish first, so the limit is checked on the list as it is now.
    if (
      files.length > room ||
      added.length > MAX_PROMPT_IMAGES - imageCount.current
    ) {
      onError(t('agent.attachment.tooMany', { count: MAX_PROMPT_IMAGES }));
    }
    if (added.length)
      onImagesChange((current) =>
        [...current, ...added].slice(0, MAX_PROMPT_IMAGES)
      );
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = imageFiles(event.clipboardData.files);
    if (files.length === 0) return;
    event.preventDefault();
    void attach(files);
  };

  const handleDragOver = (event: DragEvent) => {
    if (!disabled && event.dataTransfer.types.includes('Files')) {
      event.preventDefault();
    }
  };

  const handleDrop = (event: DragEvent) => {
    // Dropped text goes into the input as the browser does it.
    if (disabled || !event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    const files = [...event.dataTransfer.files];
    if (imageFiles(files).length < files.length) {
      onError(t('agent.attachment.unreadable'));
    }
    void attach(imageFiles(files));
  };

  // shortcut: a recalled prompt brings its mentions back as plain text, read them from the user entry, as Edit and send again does, when a recall must keep them.
  const handleRecall = (key: string) => {
    if (key === 'ArrowUp' && text === '' && lastPrompt) {
      recalled.current = lastPrompt;
      onTextChange(lastPrompt);
      pendingCaret.current = lastPrompt.length;
      return true;
    }
    if (key === 'ArrowDown' && text !== '' && text === recalled.current) {
      recalled.current = null;
      onTextChange('');
      pendingCaret.current = 0;
      return true;
    }
    return false;
  };

  const shownSuggestion =
    !disabled && !isBusy && text === '' ? suggestion : null;
  const acceptSuggestion = () => {
    if (!shownSuggestion) return;
    onTextChange(shownSuggestion);
    pendingCaret.current = shownSuggestion.length;
    inputRef.current?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // The next Tab leaves the composer again, because it holds a text then.
    if (shownSuggestion && event.key === 'Tab' && !event.shiftKey) {
      event.preventDefault();
      acceptSuggestion();
      return;
    }
    if (!event.nativeEvent.isComposing && mentions.handleKeyDown(event)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (
      !event.nativeEvent.isComposing &&
      !mentions.trigger &&
      handleRecall(event.key)
    ) {
      event.preventDefault();
      return;
    }
    if (!event.nativeEvent.isComposing && skills.handleKeyDown(event)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    // With the queue on, the keyboard can stop the answer too; open lists took their Escape above.
    if (
      event.key === 'Escape' &&
      !event.nativeEvent.isComposing &&
      isWorking &&
      canQueue
    ) {
      event.preventDefault();
      onStop();
      return;
    }
    // An IME uses Enter to commit its candidate, not to send.
    if (
      event.key !== 'Enter' ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    ) {
      return;
    }
    event.preventDefault();
    if (canSend) onSend();
  };

  return (
    <Box
      display='flex'
      flexDirection='column'
      gap={8}
      paddingInline={24}
      paddingBlockStart={12}
      // The workspace leaves this room under its composer, so the two line up side by side.
      paddingBlockEnd={20}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {quote && (
        <Box
          display='flex'
          alignItems='flex-start'
          gap={8}
          paddingInlineStart={8}
          borderInlineStartWidth='medium'
          borderColor='light'
          color='hint'
          fontScale='p2'
        >
          <Box
            flexGrow={1}
            style={{
              whiteSpace: 'pre-wrap',
              maxHeight: 96,
              overflowY: 'auto',
              overflowWrap: 'anywhere',
            }}
          >
            {quote}
          </Box>
          <IconButton
            size='tiny'
            icon='cross'
            title={t('agent.removeQuote')}
            aria-label={t('agent.removeQuote')}
            onClick={onRemoveQuote}
          />
        </Box>
      )}
      {links.length > 0 && (
        <Box display='flex' flexWrap='wrap' gap={4}>
          {links.map((link) => (
            <LinkChip
              key={link}
              link={link}
              workspaceUrl={workspaceUrl}
              onRemove={() => onRemoveLink(link)}
            />
          ))}
        </Box>
      )}
      {shownSuggestion && (
        <Box display='flex'>
          <Chip
            renderDismissSymbol={() => null}
            title={t('agent.suggestion', { text: shownSuggestion })}
            aria-label={t('agent.suggestion', { text: shownSuggestion })}
            // A long suggestion wraps instead of ending in an ellipsis.
            style={{ height: 'auto', paddingBlock: 4 }}
            onClick={acceptSuggestion}
          >
            <Box is='span' style={{ whiteSpace: 'normal' }}>
              {shownSuggestion}
            </Box>
          </Chip>
        </Box>
      )}
      {mentions.trigger && workspaceUrl && (
        <MentionPopup
          workspaceUrl={workspaceUrl}
          kind={mentions.trigger.kind}
          items={mentions.items}
          active={mentions.active}
          listboxId={mentions.listboxId}
          onSelect={(mention) =>
            mentions.trigger && selectMention(mention, mentions.trigger)
          }
          onHover={mentions.setActive}
        />
      )}
      {skills.isOpen && (
        <SkillPopup
          items={skills.items}
          active={skills.active}
          listboxId={skills.listboxId}
          onSelect={selectSkill}
          onHover={skills.setActive}
        />
      )}
      <QueuedPrompts
        queued={queued}
        isPaused={queuePaused}
        onResume={onResumeQueue}
        onEdit={onEditQueued}
        editingId={editingQueued}
        onCancelEdit={onCancelEditQueued}
        onMove={onMoveQueued}
        onRemove={onRemoveQueued}
        onSendNow={onSendNowQueued}
        isWorking={isBusy}
        canQueue={canQueue}
      />
      {/* The workspace's own composer: the text, the images, then a toolbar. */}
      <MessageComposer>
        <MessageComposerInput
          ref={inputRef}
          style={inputStyle}
          value={text}
          placeholder={t('agent.composerPlaceholder')}
          aria-label={t('agent.composerPlaceholder')}
          role='combobox'
          aria-autocomplete='list'
          aria-expanded={Boolean(openPopup)}
          aria-controls={openPopup?.listboxId}
          aria-activedescendant={openPopup?.activeId}
          disabled={disabled}
          onChange={(event: ChangeEvent<HTMLTextAreaElement>) => {
            recalled.current = null;
            onTextChange(event.target.value);
            setCaret(event.target.selectionStart);
          }}
          onSelect={(event: SyntheticEvent<HTMLTextAreaElement>) =>
            setCaret(event.currentTarget.selectionStart)
          }
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
        />
        {images.length > 0 && (
          <MessageComposerFileGroup aria-label={t('agent.attach')}>
            {images.map((src, index) => (
              <MessageComposerFile
                // The same image can be attached twice, so the place is the key.
                // eslint-disable-next-line react/no-array-index-key
                key={index}
                fileTitle={caption(index)}
                fileSubtitle={imageFormat(src)}
                fileFormat={imageFormat(src)}
                showPreview
                previewUrl={src}
                alt={caption(index)}
                actionIcon={
                  <IconButton
                    size='mini'
                    icon='cross'
                    title={t('agent.attachment.remove')}
                    aria-label={t('agent.attachment.remove')}
                    onClick={(event) => {
                      // The file opens in the viewer on a click that reaches it.
                      event.stopPropagation();
                      onImagesChange((current) =>
                        current.filter((_, i) => i !== index)
                      );
                    }}
                  />
                }
                onClick={() => setViewing(index)}
                // Core's chip keeps its <img> inside an Avatar, so the menu takes the data URL; attachments are never SVG.
                onContextMenu={(event) => {
                  event.preventDefault();
                  invoke(
                    'agent/image-context-menu',
                    src,
                    caption(index),
                    event.clientX,
                    event.clientY,
                    null
                  ).catch((error) =>
                    console.warn('The image menu could not open', error)
                  );
                }}
              />
            ))}
          </MessageComposerFileGroup>
        )}
        <MessageComposerToolbar>
          <Box
            display='flex'
            alignItems='center'
            gap={8}
            minWidth={0}
            marginInlineEnd={8}
          >
            <MessageComposerToolbarActions>
              <MessageComposerAction
                icon='clip'
                title={t('agent.attach')}
                aria-label={t('agent.attach')}
                disabled={disabled}
                onClick={() => fileInput.current?.click()}
              />
              <RuntimeModeMenu
                provider={provider}
                mode={runtimeMode}
                disabled={disabled}
                onChange={onRuntimeModeChange}
                messageTools={messageTools}
                onMessageToolsChange={onMessageToolsChange}
              />
              <ConfigMenu
                provider={provider}
                providerStatuses={providerStatuses}
                isProviderLocked={isProviderLocked}
                onProviderChange={onProviderChange}
                configs={configs}
                disabled={disabled}
                onChange={onConfigChange}
                buttonRef={modelButtonRef}
              />
            </MessageComposerToolbarActions>
            {(view || removedView) && (
              <Box minWidth={0} overflow='hidden'>
                {view && <OpenViewChip view={view} onRemove={onRemoveView} />}
                {removedView && (
                  <OpenViewChip view={removedView} onAdd={onRestoreView} />
                )}
              </Box>
            )}
          </Box>
          <input
            ref={fileInput}
            type='file'
            accept='image/*'
            multiple
            hidden
            onChange={(event) => {
              void attach([...(event.target.files ?? [])]);
              // The same file can be chosen again after it is removed.
              event.target.value = '';
            }}
          />
          <MessageComposerToolbarSubmit>
            {meter}
            {(!isWorking || canQueue) && (
              <MessageComposerAction
                variant={canSend ? 'primary' : undefined}
                icon='send'
                title={t(sendLabel)}
                aria-label={t(sendLabel)}
                disabled={!canSend}
                onClick={onSend}
              />
            )}
            {isBusy && (
              <MessageComposerAction
                variant='danger'
                icon='stop'
                title={t('agent.stop')}
                aria-label={t('agent.stop')}
                onClick={onStop}
              />
            )}
          </MessageComposerToolbarSubmit>
        </MessageComposerToolbar>
      </MessageComposer>
      {viewing !== null && (
        <ImageViewer
          images={images.map((src, index) => ({
            src,
            alt: caption(index),
            caption: caption(index),
          }))}
          initialIndex={viewing}
          onClose={() => setViewing(null)}
        />
      )}
    </Box>
  );
};
