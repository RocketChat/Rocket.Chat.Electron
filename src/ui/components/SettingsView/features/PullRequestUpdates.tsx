import type { ChangeEvent } from 'react';
import { useCallback, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import type { Dispatch } from 'redux';

import type { RootAction } from '../../../../store/actions';
import type { RootState } from '../../../../store/rootReducer';
import { UPDATES_PULL_REQUEST_UPDATES_TOGGLED } from '../../../../updates/actions';
import { ToggleField } from './ToggleField';
import { TrackedPullRequests } from './TrackedPullRequests';

/**
 * Lets the app update to the builds of Desktop pull requests, so a tester
 * moves between them without installing each one by hand.
 */
export const PullRequestUpdates = () => {
  const { t } = useTranslation();
  const dispatch = useDispatch<Dispatch<RootAction>>();
  const isEnabled = useSelector(
    ({ isPullRequestUpdatesEnabled }: RootState) => isPullRequestUpdatesEnabled
  );
  // An administrator who fixes the update settings fixes this one too.
  const isAvailable = useSelector(
    ({
      isUpdatingAllowed,
      isUpdatingEnabled,
      isEachUpdatesSettingConfigurable,
    }: RootState) =>
      isUpdatingAllowed && isUpdatingEnabled && isEachUpdatesSettingConfigurable
  );

  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      dispatch({
        type: UPDATES_PULL_REQUEST_UPDATES_TOGGLED,
        payload: event.currentTarget.checked,
      });
    },
    [dispatch]
  );

  const id = useId();

  return (
    <>
      <ToggleField
        id={id}
        label={t('settings.options.pullRequestUpdates.title')}
        description={t('settings.options.pullRequestUpdates.description')}
        hint={
          isAvailable
            ? undefined
            : t('settings.options.pullRequestUpdates.unavailable')
        }
        checked={isAvailable && isEnabled}
        disabled={!isAvailable}
        onChange={handleChange}
      />
      {isAvailable && isEnabled && <TrackedPullRequests />}
    </>
  );
};
