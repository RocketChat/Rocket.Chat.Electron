import { Box, Button, ProgressBar } from '@rocket.chat/fuselage';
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

const windowLabel = (window: AgentUsageWindow, t: TFunction) => {
  const label = t(`${key}.usage.${window.kind}`);
  return window.model ? `${label} · ${window.model}` : label;
};

/** The newer version of an enabled agent and how much of its plan is spent. */
export const AgentProviderDetails = ({
  provider,
}: {
  provider: AgentProvider;
}) => {
  const { t, i18n } = useTranslation();
  // Undefined while the agent is asked; null when it could not answer.
  const [details, setDetails] = useState<Details | null>();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    invoke('agent/provider-details', provider)
      .then((result) => isCurrent && setDetails(result))
      .catch(() => isCurrent && setDetails(null));
    return () => {
      isCurrent = false;
    };
  }, [provider]);

  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const update = details?.update;
  const usage = details?.usage;
  const now = Date.now();

  return (
    <Box display='flex' flexDirection='column' gap={8}>
      {update && (
        <Box display='flex' flexDirection='column' gap={4}>
          <Box fontScale='c1' color='default'>
            {t(`${key}.update.available`, { version: update.version })}
          </Box>
          <Box display='flex' alignItems='center' gap={8}>
            <Box
              is='code'
              fontScale='c1'
              color='default'
              backgroundColor='tint'
              paddingInline={8}
              paddingBlock={4}
              borderRadius={4}
              flexGrow={1}
              withTruncatedText
            >
              {update.command}
            </Box>
            <Button
              small
              secondary
              onClick={() => {
                void navigator.clipboard.writeText(update.command);
                setCopied(true);
              }}
            >
              {copied ? t(`${key}.update.copied`) : t(`${key}.update.copy`)}
            </Button>
          </Box>
        </Box>
      )}
      {details === undefined && (
        <Box fontScale='c1' color='hint'>
          {t(`${key}.usage.checking`)}
        </Box>
      )}
      {details !== undefined && !usage?.length && (
        <Box fontScale='c1' color='hint'>
          {t(`${key}.usage.unavailable`)}
        </Box>
      )}
      {usage?.map((window) => {
        const left = Math.round(100 - window.usedPercent);
        const label = windowLabel(window, t);
        return (
          <Box
            key={`${window.kind}-${window.model ?? ''}`}
            display='flex'
            flexDirection='column'
            gap={4}
          >
            <Box fontScale='c1' color='default'>
              {window.resetsAt === null
                ? t(`${key}.usage.leftNoReset`, { label, left })
                : t(`${key}.usage.left`, {
                    label,
                    left,
                    resets: resetsIn(window.resetsAt, now, i18n.language),
                  })}
            </Box>
            <ProgressBar
              percentage={left}
              variant={left <= 10 ? 'danger' : 'info'}
              aria-label={label}
            />
          </Box>
        );
      })}
    </Box>
  );
};
