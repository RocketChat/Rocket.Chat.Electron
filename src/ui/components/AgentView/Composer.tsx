import {
  Box,
  Button,
  Chip,
  IconButton,
  TextAreaInput,
} from '@rocket.chat/fuselage';
import type {
  ClipboardEvent,
  Dispatch,
  DragEvent,
  KeyboardEvent,
  RefObject,
  SetStateAction,
} from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type {
  AgentConfigOption,
  AgentMention,
  AgentProvider,
  AgentPromptView,
  AgentProviderStatus,
  AgentRuntimeMode,
} from '../../../agent/common';
import { MAX_PROMPT_IMAGES } from '../../../agent/common';
import { AttachedImages } from './AttachedImages';
import { ConfigMenu } from './ConfigMenu';
import type { MentionTrigger } from './MentionPopup';
import { MentionPopup, mentionText, useMentionPopup } from './MentionPopup';
import { OpenViewChip } from './OpenView';
import { imageFiles, readAttachment } from './attachments';

type ComposerProps = {
  text: string;
  onTextChange: (text: string) => void;
  /** The last prompt of the open conversation, which ArrowUp puts back in an empty composer. */
  lastPrompt: string | null;
  links: string[];
  onRemoveLink: (link: string) => void;
  /** The room or thread open in the workspace view, which goes with the message. */
  view: AgentPromptView | undefined;
  onRemoveView: () => void;
  quote: string | null;
  onRemoveQuote: () => void;
  images: string[];
  onImagesChange: Dispatch<SetStateAction<string[]>>;
  provider: AgentProvider;
  providerStatuses: AgentProviderStatus[];
  /** A started conversation stays with its agent. */
  isProviderLocked: boolean;
  onProviderChange: (provider: AgentProvider) => void;
  runtimeMode: AgentRuntimeMode;
  onRuntimeModeChange: (mode: AgentRuntimeMode) => void;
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
  disabled: boolean;
  onSend: () => void;
  onStop: () => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
};

export const Composer = ({
  text,
  onTextChange,
  lastPrompt,
  links,
  onRemoveLink,
  view,
  onRemoveView,
  quote,
  onRemoveQuote,
  images,
  onImagesChange,
  provider,
  providerStatuses,
  isProviderLocked,
  onProviderChange,
  runtimeMode,
  onRuntimeModeChange,
  configs,
  onConfigChange,
  onError,
  onMention,
  workspaceUrl,
  isWorking,
  disabled,
  onSend,
  onStop,
  inputRef,
}: ComposerProps) => {
  const { t } = useTranslation();
  const fileInput = useRef<HTMLInputElement>(null);
  const [caret, setCaret] = useState(0);
  const pendingCaret = useRef<number | null>(null);
  // The text ArrowUp put back, until the user changes it; ArrowDown then empties the composer.
  const recalled = useRef<string | null>(null);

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

  useLayoutEffect(() => {
    const position = pendingCaret.current;
    if (position === null) return;
    pendingCaret.current = null;
    inputRef.current?.setSelectionRange(position, position);
    setCaret(position);
  }, [text, inputRef]);
  const canSend =
    !disabled &&
    !isWorking &&
    (text.trim() !== '' || links.length > 0 || !!quote || images.length > 0);

  const attach = async (files: File[]) => {
    const room = MAX_PROMPT_IMAGES - images.length;
    if (files.length > room) {
      onError(t('agent.attachment.tooMany', { count: MAX_PROMPT_IMAGES }));
    }
    const read = await Promise.allSettled(
      files.slice(0, Math.max(0, room)).map(readAttachment)
    );
    if (read.some(({ status }) => status === 'rejected')) {
      onError(t('agent.attachment.unreadable'));
    }
    const added = read.flatMap((result) =>
      result.status === 'fulfilled' ? [result.value] : []
    );
    if (added.length) onImagesChange((current) => [...current, ...added]);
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
    if (disabled) return;
    event.preventDefault();
    const files = [...event.dataTransfer.files];
    if (imageFiles(files).length < files.length) {
      onError(t('agent.attachment.unreadable'));
    }
    void attach(imageFiles(files));
  };

  // shortcut: a recalled prompt brings its mentions back as plain text, store them on the user entry when a resend must keep them.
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

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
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
      padding={12}
      borderBlockStartWidth={1}
      borderColor='extra-light'
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {quote && (
        <Box
          display='flex'
          alignItems='flex-start'
          gap={8}
          paddingInlineStart={8}
          borderInlineStartWidth={4}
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
            tiny
            icon='cross'
            title={t('agent.removeQuote')}
            aria-label={t('agent.removeQuote')}
            onClick={onRemoveQuote}
          />
        </Box>
      )}
      {(view || links.length > 0) && (
        <Box display='flex' flexWrap='wrap' gap={4}>
          {view && <OpenViewChip view={view} onRemove={onRemoveView} />}
          {links.map((link) => (
            <Chip
              key={link}
              title={`${t('agent.removeLink')}: ${link}`}
              onClick={() => onRemoveLink(link)}
            >
              {link}
            </Chip>
          ))}
        </Box>
      )}
      {images.length > 0 && (
        <AttachedImages
          images={images}
          size={56}
          onRemove={(index) =>
            onImagesChange((current) => current.filter((_, i) => i !== index))
          }
        />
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
      <Box display='flex'>
        <TextAreaInput
          ref={inputRef}
          rows={3}
          // Fuselage breaks a textarea inside words; whole words wrap here, and only a long link breaks.
          style={{ wordBreak: 'normal', overflowWrap: 'anywhere' }}
          value={text}
          placeholder={t('agent.composerPlaceholder')}
          aria-label={t('agent.composerPlaceholder')}
          role='combobox'
          aria-autocomplete='list'
          aria-expanded={Boolean(mentions.trigger)}
          aria-controls={mentions.trigger ? mentions.listboxId : undefined}
          aria-activedescendant={
            mentions.trigger ? mentions.activeId : undefined
          }
          disabled={disabled}
          onChange={(event) => {
            const input = event.target as HTMLTextAreaElement;
            recalled.current = null;
            onTextChange(input.value);
            setCaret(input.selectionStart);
          }}
          onSelect={(event) =>
            setCaret((event.target as HTMLTextAreaElement).selectionStart)
          }
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
        />
      </Box>
      <Box display='flex' flexWrap='wrap' alignItems='center' gap={8}>
        <IconButton
          small
          icon='clip'
          title={t('agent.attach')}
          aria-label={t('agent.attach')}
          disabled={disabled}
          onClick={() => fileInput.current?.click()}
        />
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
        <ConfigMenu
          provider={provider}
          providerStatuses={providerStatuses}
          isProviderLocked={isProviderLocked}
          onProviderChange={onProviderChange}
          configs={configs}
          runtimeMode={runtimeMode}
          onRuntimeModeChange={onRuntimeModeChange}
          disabled={disabled}
          onChange={onConfigChange}
        />
        <Box flexGrow={1} />
        {isWorking ? (
          <Button small danger icon='stop' onClick={onStop}>
            {t('agent.stop')}
          </Button>
        ) : (
          <Button
            small
            primary
            icon='send'
            disabled={!canSend}
            onClick={onSend}
          >
            {t('agent.send')}
          </Button>
        )}
      </Box>
    </Box>
  );
};
