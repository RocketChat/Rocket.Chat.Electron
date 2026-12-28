import { Box, Button, IconButton, Tag } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';
import { useDispatch } from 'react-redux';
import type { Dispatch } from 'redux';

import type { RootAction } from '../../../../store/actions';
import { UPDATES_PULL_REQUEST_UNTRACKED } from '../../../../updates/actions';
import type { TrackedPullRequest } from '../../../../updates/common';
import { pullRequestChannel } from '../../../../updates/common';
import { ABOUT_DIALOG_UPDATE_CHANNEL_CHANGED } from '../../../actions';
import { pullRequestTagVariants } from './UiPreviewHistoryItem';

type TrackedPullRequestItemProps = {
  entry: TrackedPullRequest;
  isCurrent: boolean;
};

export const TrackedPullRequestItem = ({
  entry: { number, pullRequest, build },
  isCurrent,
}: TrackedPullRequestItemProps) => {
  const { t, i18n } = useTranslation();
  const dispatch = useDispatch<Dispatch<RootAction>>();

  const describeBuild = () => {
    if (build === undefined) {
      return t('settings.options.pullRequestUpdates.reading');
    }
    if (build === null) {
      return t('settings.options.pullRequestUpdates.noBuild');
    }
    const date = build.releaseDate
      ? new Date(build.releaseDate).toLocaleString(i18n.language, {
          dateStyle: 'medium',
          timeStyle: 'short',
        })
      : undefined;
    return date
      ? t('settings.options.pullRequestUpdates.buildAt', {
          version: build.version,
          date,
        })
      : t('settings.options.pullRequestUpdates.build', {
          version: build.version,
        });
  };

  const label = `#${number}`;

  return (
    <Box
      display='flex'
      alignItems='center'
      justifyContent='space-between'
      marginBlockEnd={12}
      aria-label={label}
      role='group'
    >
      <Box display='flex' flexDirection='column' flexGrow={1} minWidth={0}>
        <Box display='flex' alignItems='center' minWidth={0}>
          <Box fontScale='p2m' color='default'>
            {label}
          </Box>
          {pullRequest && (
            <Box flexShrink={0} marginInlineStart={8}>
              <Tag variant={pullRequestTagVariants[pullRequest.state]}>
                {t(
                  `settings.options.uiPreview.pullRequestState.${pullRequest.state}`
                )}
              </Tag>
            </Box>
          )}
        </Box>
        {pullRequest && (
          <Box
            fontScale='c1'
            color='hint'
            withTruncatedText
            title={`${label} · ${pullRequest.title}`}
          >
            {pullRequest.title}
          </Box>
        )}
        <Box fontScale='c1' color='hint'>
          {describeBuild()}
        </Box>
      </Box>
      <Box
        display='flex'
        alignItems='center'
        flexShrink={0}
        gap='x4'
        marginInlineStart={8}
      >
        {isCurrent ? (
          <Box fontScale='c1' color='status-font-on-success'>
            {t('settings.options.pullRequestUpdates.current')}
          </Box>
        ) : (
          <Button
            size='small'
            disabled={!build}
            onClick={() =>
              dispatch({
                type: ABOUT_DIALOG_UPDATE_CHANNEL_CHANGED,
                payload: pullRequestChannel(number),
              })
            }
          >
            {t('settings.options.pullRequestUpdates.switch')}
          </Button>
        )}
        <IconButton
          size='small'
          icon='trash'
          title={t('settings.options.pullRequestUpdates.remove')}
          aria-label={t('settings.options.pullRequestUpdates.remove')}
          onClick={() =>
            dispatch({ type: UPDATES_PULL_REQUEST_UNTRACKED, payload: number })
          }
        />
      </Box>
    </Box>
  );
};
