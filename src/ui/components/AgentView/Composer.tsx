import {
  Box,
  Button,
  Chip,
  IconButton,
  TextAreaInput,
} from '@rocket.chat/fuselage';
import type { KeyboardEvent, Ref } from 'react';
import { useTranslation } from 'react-i18next';

type ComposerProps = {
  text: string;
  onTextChange: (text: string) => void;
  links: string[];
  onRemoveLink: (link: string) => void;
  quote: string | null;
  onRemoveQuote: () => void;
  isWorking: boolean;
  disabled: boolean;
  onSend: () => void;
  onStop: () => void;
  inputRef: Ref<HTMLTextAreaElement>;
};

export const Composer = ({
  text,
  onTextChange,
  links,
  onRemoveLink,
  quote,
  onRemoveQuote,
  isWorking,
  disabled,
  onSend,
  onStop,
  inputRef,
}: ComposerProps) => {
  const { t } = useTranslation();
  const canSend =
    !disabled &&
    !isWorking &&
    (text.trim() !== '' || links.length > 0 || !!quote);

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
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
      {links.length > 0 && (
        <Box display='flex' flexWrap='wrap' gap={4}>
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
      <Box display='flex'>
        <TextAreaInput
          ref={inputRef}
          rows={3}
          value={text}
          placeholder={t('agent.composerPlaceholder')}
          aria-label={t('agent.composerPlaceholder')}
          disabled={disabled}
          onChange={(event) =>
            onTextChange((event.target as HTMLTextAreaElement).value)
          }
          onKeyDown={handleKeyDown}
        />
      </Box>
      <Box display='flex' justifyContent='flex-end' gap={8}>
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
