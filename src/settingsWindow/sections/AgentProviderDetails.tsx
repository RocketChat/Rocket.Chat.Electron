import { Box, Icon, IconButton, ProgressBar } from '@rocket.chat/fuselage';
import type { TFunction } from 'i18next';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type {
  AgentProvider,
  AgentProviderDetails as Details,
  AgentUsageWindow,
} from '../../agent/common';
import { invoke } from '../../ipc/renderer';

const key = 'settings.options.agentProvider';

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['day', 24 * 60 * 60_000],
  ['hour', 60 * 60_000],
  ['minute', 60_000],
];

/** "in 3 hours", in the app's language; the largest unit that fits once, and never less than a minute. */
export const resetsIn = (resetsAt: number, now: number, language: string) => {
  const left = Math.max(0, resetsAt - now);
  const [unit, size] = UNITS.find(([, size]) => left >= size) ?? UNITS[2];
  return new Intl.RelativeTimeFormat(language, { numeric: 'always' }).format(
    Math.max(1, Math.round(left / size)),
    unit
  );
};

/**
 * When the limit resets, in the app's language: "3:45 PM" today, "tomorrow 9:00 AM", "Fri 9:00 AM"
 * in the next six days (a later reset could share today's weekday), and the date after that.
 */
export const resetsOn = (resetsAt: number, now: number, language: string) => {
  const date = new Date(resetsAt);
  const time = { hour: 'numeric', minute: '2-digit' } as const;
  const clock = new Intl.DateTimeFormat(language, time).format(date);
  const today = new Date(now);
  if (date.toDateString() === today.toDateString()) return clock;
  today.setDate(today.getDate() + 1);
  if (date.toDateString() === today.toDateString()) {
    const tomorrow = new Intl.RelativeTimeFormat(language, {
      numeric: 'auto',
    }).format(1, 'day');
    return `${tomorrow} ${clock}`;
  }
  const day =
    resetsAt - now < 6 * UNITS[0][1]
      ? ({ weekday: 'short' } as const)
      : ({ month: 'short', day: 'numeric' } as const);
  return new Intl.DateTimeFormat(language, { ...day, ...time }).format(date);
};

export const windowLabel = (window: AgentUsageWindow, t: TFunction) => {
  const label = t(`${key}.usage.${window.kind}`);
  return window.model ? `${label} · ${window.model}` : label;
};

/**
 * The newer version of an enabled agent and how much of its plan is spent. The last answer
 * stays on screen while a new one comes, after each change of `refreshKey`.
 */
export const AgentProviderDetails = ({
  provider,
  refreshKey,
}: {
  provider: AgentProvider;
  refreshKey?: number;
}) => {
  const { t, i18n } = useTranslation();
  // Undefined while the agent is asked; null when it could not answer.
  const [details, setDetails] = useState<Details | null>();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    invoke('agent/last-provider-details', provider)
      .then((last) => {
        if (isCurrent && last) setDetails((current) => current ?? last);
      })
      .catch(() => undefined);
    return () => {
      isCurrent = false;
    };
  }, [provider]);

  useEffect(() => {
    let isCurrent = true;
    invoke('agent/provider-details', provider)
      .then((result) => isCurrent && setDetails(result))
      .catch(() => isCurrent && setDetails(null));
    return () => {
      isCurrent = false;
    };
  }, [provider, refreshKey]);

  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const update = details?.update;
  const usage = details?.usage;
  const now = Date.now();

  return (
    <Box display='flex' flexDirection='column' gap={12}>
      {update && (
        <Box display='flex' alignItems='center' flexWrap='wrap' gap={8}>
          <Icon name='info-circled' size='x16' color='info' />
          <Box fontScale='c1' color='default'>
            {t(`${key}.update.available`, { version: update.version })}
          </Box>
          <Box
            is='code'
            fontFamily='mono'
            fontScale='c1'
            color='default'
            backgroundColor='tint'
            paddingInline='x4'
            borderRadius='medium'
            withTruncatedText
          >
            {update.command}
          </Box>
          <IconButton
            size='mini'
            icon={copied ? 'check' : 'copy'}
            title={t(`${key}.update.${copied ? 'copied' : 'copy'}`)}
            aria-label={t(`${key}.update.${copied ? 'copied' : 'copy'}`)}
            onClick={() => {
              void navigator.clipboard.writeText(update.command);
              setCopied(true);
            }}
          />
        </Box>
      )}
      {details === undefined && (
        <Box fontScale='c1' color='hint'>
          {t(`${key}.usage.checking`)}
        </Box>
      )}
      {details === null && (
        <Box fontScale='c1' color='hint'>
          {t(`${key}.usage.unavailable`)}
        </Box>
      )}
      {!!usage?.length && (
        // One column for each limit; they wrap below each other in a narrow window.
        <Box display='flex' flexWrap='wrap' gap={16}>
          {usage.map((window) => {
            const left = Math.round(100 - window.usedPercent);
            const label = windowLabel(window, t);
            return (
              <Box
                key={`${window.kind}-${window.model ?? ''}`}
                display='flex'
                flexDirection='column'
                gap={4}
                flexGrow={1}
                flexBasis='0'
                minWidth='x160'
              >
                <Box display='flex' justifyContent='space-between' gap={8}>
                  <Box fontScale='c1' color='default' withTruncatedText>
                    {label}
                  </Box>
                  <Box fontScale='c1' color='default' flexShrink={0}>
                    {t(`${key}.usage.left`, { left })}
                  </Box>
                </Box>
                <ProgressBar
                  percentage={left}
                  variant={left <= 10 ? 'danger' : 'info'}
                  aria-label={label}
                />
                {window.resetsAt !== null && (
                  <Box fontScale='c1' color='hint' withTruncatedText>
                    {t(`${key}.usage.resets`, {
                      resets: resetsIn(window.resetsAt, now, i18n.language),
                    })}
                  </Box>
                )}
              </Box>
            );
          })}
        </Box>
      )}
    </Box>
  );
};
