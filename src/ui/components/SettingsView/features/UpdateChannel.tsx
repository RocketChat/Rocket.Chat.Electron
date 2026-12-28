import { Select } from '@rocket.chat/fuselage';
import type { SelectOption } from '@rocket.chat/fuselage';
import { useCallback, useId, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import type { Dispatch } from 'redux';

import type { RootAction } from '../../../../store/actions';
import type { RootState } from '../../../../store/rootReducer';
import {
  getBuildChannel,
  parsePullRequestChannel,
  pullRequestChannel,
  UPDATE_CHANNELS,
} from '../../../../updates/common';
import { ABOUT_DIALOG_UPDATE_CHANNEL_CHANGED } from '../../../actions';
import { selectCanUsePullRequestChannels } from '../../../selectors';
import { SettingField } from './SettingField';

type UpdateChannelProps = {
  className?: string;
};

/**
 * Which release stream the app updates from.
 *
 * Developer-mode only, and hidden entirely when the build cannot update
 * itself — offering a channel that will never be checked is worse than not
 * offering one.
 */
export const UpdateChannel = (props: UpdateChannelProps) => {
  const { t } = useTranslation();
  const dispatch = useDispatch<Dispatch<RootAction>>();

  const updateChannel = useSelector(
    ({ updateChannel }: RootState) => updateChannel
  );
  const canUsePullRequestChannels = useSelector(
    selectCanUsePullRequestChannels
  );
  const appVersion = useSelector(({ appVersion }: RootState) => appVersion);
  // A pull request channel the updater cannot use reads the stable release
  // feed, so show that. A pull request build keeps its own feed.
  const shownChannel =
    parsePullRequestChannel(updateChannel) !== null &&
    !canUsePullRequestChannels &&
    updateChannel !== getBuildChannel(appVersion ?? '')
      ? 'latest'
      : updateChannel;
  const trackedPullRequests = useSelector(
    ({ trackedPullRequests }: RootState) => trackedPullRequests
  );

  // The pull requests listed in Experimental, and always the one in use.
  const options = useMemo<SelectOption[]>(() => {
    const pullRequests = canUsePullRequestChannels
      ? trackedPullRequests.map(({ number }) => number)
      : [];
    const current = parsePullRequestChannel(shownChannel);
    if (current !== null && !pullRequests.includes(current)) {
      pullRequests.push(current);
    }

    return [
      ...UPDATE_CHANNELS.map(
        (channel) =>
          [channel, t(`dialog.about.updateChannel.${channel}`)] as SelectOption
      ).sort(([, a], [, b]) => a.localeCompare(b)),
      ...pullRequests.map(
        (pr) =>
          [
            pullRequestChannel(pr),
            t('dialog.about.updateChannel.pullRequest', { pr }),
          ] as SelectOption
      ),
    ];
  }, [canUsePullRequestChannels, t, trackedPullRequests, shownChannel]);

  const handleChange = useCallback(
    (value: unknown) => {
      dispatch({
        type: ABOUT_DIALOG_UPDATE_CHANNEL_CHANGED,
        payload: String(value),
      });
    },
    [dispatch]
  );

  const fieldId = useId();

  return (
    <SettingField
      className={props.className}
      htmlFor={fieldId}
      label={t('dialog.about.updateChannel.label')}
      description={t('dialog.about.updateChannel.description')}
    >
      <Select
        id={fieldId}
        options={options}
        value={shownChannel}
        onChange={handleChange}
      />
    </SettingField>
  );
};
