import { Box, Button, TextInput } from '@rocket.chat/fuselage';
import type { ChangeEvent, KeyboardEvent } from 'react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import type { Dispatch } from 'redux';

import type { RootAction } from '../../../../store/actions';
import type { RootState } from '../../../../store/rootReducer';
import {
  UPDATES_PULL_REQUEST_TRACKED,
  UPDATES_PULL_REQUESTS_REFRESH_REQUESTED,
} from '../../../../updates/actions';
import {
  isPullRequestNumber,
  pullRequestChannel,
} from '../../../../updates/common';
import { TrackedPullRequestItem } from './TrackedPullRequestItem';

/** Accepts `3700` or `#3700`. */
export const parsePullRequestInput = (value: string): number | null => {
  const match = /^#?(\d{1,9})$/.exec(value.trim());
  const pr = match ? Number(match[1]) : null;
  return isPullRequestNumber(pr) ? pr : null;
};

/** The pull requests the app can update from, and the field that adds one. */
export const TrackedPullRequests = () => {
  const { t } = useTranslation();
  const dispatch = useDispatch<Dispatch<RootAction>>();
  const trackedPullRequests = useSelector(
    ({ trackedPullRequests }: RootState) => trackedPullRequests
  );
  const updateChannel = useSelector(
    ({ updateChannel }: RootState) => updateChannel
  );
  const [input, setInput] = useState('');
  const pr = parsePullRequestInput(input);

  // A pull request gets new builds and changes state while Settings is closed.
  useEffect(() => {
    dispatch({ type: UPDATES_PULL_REQUESTS_REFRESH_REQUESTED });
  }, [dispatch]);

  // Not a <form>: the settings sections already render inside one.
  const handleAdd = () => {
    if (pr === null) {
      return;
    }
    dispatch({ type: UPDATES_PULL_REQUEST_TRACKED, payload: pr });
    setInput('');
  };

  return (
    <Box display='flex' flexDirection='column' gap='x16' marginBlockEnd={16}>
      <Box display='flex' alignItems='center' gap='x8'>
        <TextInput
          aria-label={t('settings.options.pullRequestUpdates.placeholder')}
          placeholder={t('settings.options.pullRequestUpdates.placeholder')}
          value={input}
          onChange={(event: ChangeEvent<HTMLInputElement>) =>
            setInput(event.currentTarget.value)
          }
          onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              handleAdd();
            }
          }}
        />
        <Button variant='primary' disabled={pr === null} onClick={handleAdd}>
          {t('settings.options.pullRequestUpdates.add')}
        </Button>
      </Box>
      {trackedPullRequests.length > 0 && (
        <Box display='flex' flexDirection='column'>
          {trackedPullRequests.map((entry) => (
            <TrackedPullRequestItem
              key={entry.number}
              entry={entry}
              isCurrent={updateChannel === pullRequestChannel(entry.number)}
            />
          ))}
        </Box>
      )}
    </Box>
  );
};
