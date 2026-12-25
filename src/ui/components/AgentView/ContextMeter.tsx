import { css } from '@rocket.chat/css-in-js';
import {
  Box,
  Button,
  Dropdown,
  Palette,
  ProgressBar,
} from '@rocket.chat/fuselage';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

import { CONTEXT_COMPACT_SHARE } from '../../../agent/common';
import { Backdrop, PanelLayer } from './RuntimeModeMenu';

/** From this shown percent on, the meter warns that the conversation is near the end of the context. */
const WARNING_PERCENT = 80;

const meterStyle = css`
  border: 0;
  background: transparent;
  cursor: pointer;

  &:hover,
  &[aria-expanded='true'] {
    background-color: ${Palette.surface['surface-hover']};
  }

  &:focus-visible {
    outline: 2px solid ${Palette.stroke['stroke-highlight']};
  }
`;

// The dropdown shows its content only after it finds a place for it, so the content itself takes
// the focus when it appears.
const focusPanel = (panel: HTMLElement | null) =>
  panel?.focus({ preventScroll: true });

type ContextMeterProps = {
  used: number;
  size: number;
  /** Shows only the percent, so that a narrow header keeps room for the title. */
  isCompact?: boolean;
  /** The agent is answering, so its context cannot be cleared now. */
  isWorking: boolean;
  /** The share from which the app shortens the session. */
  compactShare?: number;
  onClear: () => void;
};

/**
 * How much of the model's context the conversation's session holds, from the agent's last usage
 * report. A click explains what the context is, and offers to clear it.
 */
export const ContextMeter = ({
  used,
  size,
  isCompact = false,
  isWorking,
  compactShare = CONTEXT_COMPACT_SHARE,
  onClear,
}: ContextMeterProps) => {
  const { t, i18n } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const reference = useRef<HTMLButtonElement>(null);
  const target = useRef<HTMLDivElement>(null);

  const share = Math.min(1, Math.max(0, used / size));
  // The shown percent is rounded, so the warning follows it: 79.5% shows as 80% and warns.
  const isWarning = Math.round(share * 100) >= WARNING_PERCENT;
  const tokens = new Intl.NumberFormat(i18n.language, {
    notation: 'compact',
    maximumFractionDigits: 1,
  });
  const percents = new Intl.NumberFormat(i18n.language, { style: 'percent' });
  const percent = percents.format(share);
  const summary = t('agent.contextMeter', {
    percent,
    used: tokens.format(used),
    size: tokens.format(size),
  });
  const bar = (
    <ProgressBar
      percentage={share * 100}
      variant={isWarning ? 'warning' : 'info'}
      aria-hidden
    />
  );

  const close = () => {
    setIsOpen(false);
    reference.current?.focus();
  };

  useEffect(() => {
    if (!isOpen) return undefined;
    // Capture, so Escape closes only the panel.
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      close();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen]);

  const section = (title: string, text: string) => (
    <Box display='flex' flexDirection='column' gap={2}>
      <Box is='h3' fontScale='c2' color='hint'>
        {title}
      </Box>
      <Box is='p' fontScale='c1' color='default'>
        {text}
      </Box>
    </Box>
  );

  return (
    <>
      <Box
        ref={reference}
        is='button'
        type='button'
        className={meterStyle}
        display='flex'
        alignItems='center'
        flexShrink={0}
        gap={4}
        paddingInline={4}
        paddingBlock={4}
        borderRadius='medium'
        title={summary}
        aria-label={summary}
        aria-haspopup='dialog'
        aria-expanded={isOpen}
        data-qa='agent-context-meter'
        data-warning={isWarning || undefined}
        onClick={() => (isOpen ? close() : setIsOpen(true))}
      >
        {!isCompact && <Box width='x24'>{bar}</Box>}
        <Box
          is='span'
          fontScale='c2'
          color={isWarning ? 'status-font-on-warning' : 'hint'}
          aria-hidden
        >
          {percent}
        </Box>
      </Box>
      {/* Outside the composer and the header, whose boxes would cut the panel. */}
      {isOpen &&
        createPortal(
          <>
            <Backdrop onMouseDown={close} />
            <PanelLayer>
              <Dropdown reference={reference} ref={target} placement='top-end'>
                <Box
                  ref={focusPanel}
                  role='dialog'
                  aria-label={t('agent.contextDetails.title')}
                  tabIndex={-1}
                  display='flex'
                  flexDirection='column'
                  gap={12}
                  style={{
                    width: 'min(320px, 90vw)',
                    maxHeight: '80vh',
                    overflowY: 'auto',
                    outline: 'none',
                  }}
                >
                  <Box
                    display='flex'
                    flexDirection='column'
                    gap={6}
                    paddingInline={16}
                  >
                    <Box
                      display='flex'
                      justifyContent='space-between'
                      fontScale='p2b'
                      color='default'
                    >
                      <Box is='h2' fontScale='p2b'>
                        {t('agent.contextDetails.title')}
                      </Box>
                      <span>{percent}</span>
                    </Box>
                    {bar}
                    <Box
                      display='flex'
                      justifyContent='space-between'
                      gap={8}
                      fontScale='c1'
                      color='hint'
                    >
                      <span>
                        {t('agent.contextDetails.tokens', {
                          used: tokens.format(used),
                          size: tokens.format(size),
                        })}
                      </span>
                      <span>
                        {t('agent.contextDetails.free', {
                          free: tokens.format(Math.max(0, size - used)),
                        })}
                      </span>
                    </Box>
                    {isWarning && (
                      <Box fontScale='c1' color='status-font-on-warning'>
                        {t('agent.contextDetails.almostFull')}
                      </Box>
                    )}
                  </Box>
                  <Box
                    display='flex'
                    flexDirection='column'
                    gap={12}
                    paddingInline={16}
                    paddingBlockStart={12}
                    borderBlockStartWidth='default'
                    borderColor='extra-light'
                  >
                    {section(
                      t('agent.contextDetails.holdsTitle'),
                      t('agent.contextDetails.holds')
                    )}
                    {section(
                      t('agent.contextDetails.fullTitle'),
                      t('agent.contextDetails.full', {
                        percent: percents.format(compactShare),
                      })
                    )}
                  </Box>
                  <Box
                    display='flex'
                    alignItems='center'
                    gap={12}
                    paddingInline={16}
                    paddingBlockStart={12}
                    borderBlockStartWidth='default'
                    borderColor='extra-light'
                  >
                    <Box flexShrink={0}>
                      <Button
                        size='small'
                        disabled={isWorking}
                        onClick={() => {
                          setIsOpen(false);
                          onClear();
                        }}
                      >
                        {t('agent.conversationMenu.clearContext')}
                      </Button>
                    </Box>
                    <Box fontScale='c1' color='hint'>
                      {t('agent.contextDetails.clearHint')}
                    </Box>
                  </Box>
                </Box>
              </Dropdown>
            </PanelLayer>
          </>,
          document.body
        )}
    </>
  );
};
