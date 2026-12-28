import { Box, Field, FieldLabel, FieldRow } from '@rocket.chat/fuselage';
import { useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import type {
  E2EESearchIndexUnavailableReason,
  E2EESearchServerIndexStats,
} from '../../../../e2eeSearch/types';
import { dispatch } from '../../../../store';
import type { RootState } from '../../../../store/rootReducer';
import { SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED } from '../../../actions';

type E2eeSearchIndexStatsProps = {
  className?: string;
};

const unavailableKeys: Record<E2EESearchIndexUnavailableReason, string> = {
  'no-encryption':
    'settings.options.e2eeSearchIndexStats.unavailable.no-encryption',
  'basic-text-backend':
    'settings.options.e2eeSearchIndexStats.unavailable.basic-text-backend',
  'keychain-timeout':
    'settings.options.e2eeSearchIndexStats.unavailable.keychain-timeout',
  'hard-coded-wrap':
    'settings.options.e2eeSearchIndexStats.unavailable.hard-coded-wrap',
  'user-limit': 'settings.options.e2eeSearchIndexStats.unavailable.user-limit',
};

// A snap reaches the keyring only through its interface, so the usual advice
// (install a keyring) does not help there.
const unavailableKeyOf = (reason: E2EESearchIndexUnavailableReason) =>
  process.env.SNAP &&
  (reason === 'basic-text-backend' || reason === 'hard-coded-wrap')
    ? 'settings.options.e2eeSearchIndexStats.unavailable.snap'
    : unavailableKeys[reason];

// The commands stay on one line, so that the reader can copy them.
const COMMANDS =
  /(--password-store=gnome-libsecret|sudo snap connect rocketchat-desktop:password-manager-service)/;
const withCommands = (text: string) =>
  text.split(COMMANDS).map((part, index) =>
    index % 2 ? (
      <Box key={index} is='code' style={{ whiteSpace: 'nowrap' }}>
        {part}
      </Box>
    ) : (
      part
    )
  );

// While the view is shown, the stats are asked for again at this rate, so the
// count follows the indexing of the web client.
export const E2EE_SEARCH_INDEX_STATS_REFRESH_MS = 5_000;

// How long the page keeps the keyring warning in view while Settings loads.
export const E2EE_SEARCH_WARNING_FOLLOW_MS = 1_500;

// The local search index of encrypted messages, for each server: how many
// messages it holds, how much disk it takes, and whether it is encrypted on
// disk. The main process collects it when Settings asks.
export const E2eeSearchIndexStats = (props: E2eeSearchIndexStatsProps) => {
  const { t } = useTranslation();
  const stats = useSelector(
    ({ e2eeSearchIndexStats }: RootState) => e2eeSearchIndexStats
  );

  useEffect(() => {
    const request = () =>
      dispatch({ type: SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED });
    request();
    const timer = setInterval(request, E2EE_SEARCH_INDEX_STATS_REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  // The warning sits below the fold, so the page scrolls to it when it opens
  // with one, and again on each link from a workspace (such as the button of
  // the search panel). A warning that comes later does not move the page.
  const requestedSection = useSelector(
    ({ settingsWindowRequestedSection }: RootState) =>
      settingsWindowRequestedSection
  );
  const scrolledFor = useRef<
    RootState['settingsWindowRequestedSection'] | undefined
  >(undefined);
  // The sections above the warning load after it and push it down, so the
  // page follows the warning for a short time. `offsetTop` does not change
  // when the user scrolls, so the page does not fight the user.
  const stopFollowing = useRef<(() => void) | undefined>(undefined);
  const scrollToWarning = useCallback(
    (node: HTMLElement | null) => {
      if (!node || scrolledFor.current === requestedSection) return;
      scrolledFor.current = requestedSection;
      stopFollowing.current?.();
      const until = Date.now() + E2EE_SEARCH_WARNING_FOLLOW_MS;
      let top: number | undefined;
      let frame = 0;
      const follow = () => {
        if (!node.isConnected) return;
        if (node.offsetTop !== top) {
          top = node.offsetTop;
          node.scrollIntoView({ block: 'center' });
        }
        if (Date.now() < until) frame = requestAnimationFrame(follow);
      };
      follow();
      stopFollowing.current = () => cancelAnimationFrame(frame);
    },
    [requestedSection]
  );
  useEffect(() => () => stopFollowing.current?.(), []);
  useEffect(() => {
    if (stats && scrolledFor.current === undefined) {
      scrolledFor.current = requestedSection;
    }
  }, [stats, requestedSection]);

  // A closed index is an encrypted snapshot, so its count is known only
  // after the workspace opens it. The index of a removed server never opens
  // again, so its line has no count.
  const countOf = (server: E2EESearchServerIndexStats) => {
    if (server.docs !== undefined) {
      return t('settings.options.e2eeSearchIndexStats.messages', {
        count: server.docs,
      });
    }
    return server.serverUrl
      ? t('settings.options.e2eeSearchIndexStats.countWhenOpen')
      : undefined;
  };

  return (
    <Field className={props.className}>
      <FieldLabel>
        {t('settings.options.e2eeSearchIndexStats.title')}
      </FieldLabel>
      {stats?.length === 0 && (
        <FieldRow>
          <Box fontScale='p2' color='hint'>
            {t('settings.options.e2eeSearchIndexStats.empty')}
          </Box>
        </FieldRow>
      )}
      {stats?.map((server, index) => (
        <FieldRow key={server.serverUrl ?? `removed-${index}`}>
          <Box display='flex' flexDirection='column' minWidth={0}>
            <Box fontScale='p2m' color='default' withTruncatedText>
              {server.serverUrl ??
                t('settings.options.e2eeSearchIndexStats.removedServer')}
            </Box>
            {/* A server whose open was refused can have no index. */}
            {server.users > 0 && (
              <Box fontScale='c1' color='hint'>
                {[
                  countOf(server),
                  t('settings.options.e2eeSearchIndexStats.onDisk', {
                    size: server.bytesOnDisk,
                  }),
                  t('settings.options.e2eeSearchIndexStats.encrypted'),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Box>
            )}
            {server.limitedReason && (
              <Box fontScale='c1' color='hint'>
                {t(
                  'settings.options.e2eeSearchIndexStats.limit.native-module-unavailable'
                )}
              </Box>
            )}
            {server.unavailable && (
              <Box
                ref={scrollToWarning}
                fontScale='c1'
                color='status-font-on-warning'
              >
                {withCommands(t(unavailableKeyOf(server.unavailable)))}
              </Box>
            )}
          </Box>
        </FieldRow>
      ))}
    </Field>
  );
};
