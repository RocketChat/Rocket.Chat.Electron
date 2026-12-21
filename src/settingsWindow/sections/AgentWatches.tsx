import { Box, IconButton } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

import type { AgentWatch } from '../../agent/common';
import { MAX_WATCHES } from '../../agent/common';

const key = 'settings.options.agentWatches';

/** The watches that the user approved on the agent's cards, each with Pause and Delete. */
export const AgentWatches = ({
  watches,
  onChange,
}: {
  watches: AgentWatch[];
  onChange: (watches: AgentWatch[]) => void;
}) => {
  const { t } = useTranslation();
  const update = (id: string, changes: Partial<AgentWatch>) =>
    onChange(
      watches.map((watch) =>
        watch.id === id ? { ...watch, ...changes } : watch
      )
    );

  // Resume keeps the limit that approving a new watch keeps, for each workspace.
  const isFull = ({ workspaceUrl }: AgentWatch) =>
    watches.filter(
      (other) => !other.paused && other.workspaceUrl === workspaceUrl
    ).length >= MAX_WATCHES;

  if (watches.length === 0) {
    return (
      <Box fontScale='c1' color='hint' marginBlockStart={8}>
        {t(`${key}.empty`)}
      </Box>
    );
  }

  return (
    <Box
      display='flex'
      flexDirection='column'
      gap={16}
      width='full'
      marginBlockStart={8}
    >
      {watches.map((watch) => (
        <Box key={watch.id} display='flex' alignItems='center' gap={8}>
          <Box display='flex' flexDirection='column' flexGrow={1} minWidth={0}>
            <Box
              fontScale='p2m'
              color={watch.paused ? 'hint' : 'default'}
              withTruncatedText
            >
              {watch.roomName}
            </Box>
            <Box fontScale='c1' color='hint' withTruncatedText>
              {watch.paused
                ? t(`${key}.paused`)
                : [
                    watch.keyword &&
                      t(`${key}.keyword`, { keyword: watch.keyword }),
                    watch.mention && t(`${key}.mention`),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
            </Box>
          </Box>
          <IconButton
            icon={watch.paused ? 'play' : 'pause'}
            size='small'
            disabled={watch.paused && isFull(watch)}
            title={
              watch.paused && isFull(watch)
                ? t(`${key}.full`, { count: MAX_WATCHES })
                : t(watch.paused ? `${key}.resume` : `${key}.pause`)
            }
            aria-label={t(watch.paused ? `${key}.resume` : `${key}.pause`)}
            onClick={() =>
              update(
                watch.id,
                // A resumed watch skips what was said while it was paused.
                watch.paused
                  ? { paused: false, since: Date.now() }
                  : { paused: true }
              )
            }
          />
          <IconButton
            icon='trash'
            size='small'
            title={t(`${key}.delete`)}
            aria-label={t(`${key}.delete`)}
            onClick={() =>
              onChange(watches.filter(({ id }) => id !== watch.id))
            }
          />
        </Box>
      ))}
    </Box>
  );
};
