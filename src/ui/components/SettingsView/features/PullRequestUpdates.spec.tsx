import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { createStore } from 'redux';

import {
  UPDATES_PULL_REQUEST_TRACKED,
  UPDATES_PULL_REQUEST_UPDATES_TOGGLED,
  UPDATES_PULL_REQUESTS_REFRESH_REQUESTED,
} from '../../../../updates/actions';
import type { TrackedPullRequest } from '../../../../updates/common';
import { ABOUT_DIALOG_UPDATE_CHANNEL_CHANGED } from '../../../actions';
import { PullRequestUpdates } from './PullRequestUpdates';
import { parsePullRequestInput } from './TrackedPullRequests';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, string>) =>
      options ? `${key} ${Object.values(options).join(' ')}` : key,
    i18n: { language: 'en' },
  }),
}));

const renderUpdates = ({
  isPullRequestUpdatesEnabled = true,
  isEachUpdatesSettingConfigurable = true,
  trackedPullRequests = [] as TrackedPullRequest[],
  updateChannel = 'latest',
} = {}) => {
  const state = {
    isPullRequestUpdatesEnabled,
    isUpdatingAllowed: true,
    isUpdatingEnabled: true,
    isEachUpdatesSettingConfigurable,
    trackedPullRequests,
    updateChannel,
  };
  const store = createStore((current = state) => current);
  jest.spyOn(store, 'dispatch');
  render(
    <Provider store={store}>
      <PullRequestUpdates />
    </Provider>
  );
  return store.dispatch as jest.Mock;
};

describe('PullRequestUpdates', () => {
  it.each([
    ['3700', 3700],
    [' #3700 ', 3700],
    ['0', null],
    ['37a', null],
    ['https://github.com/RocketChat/Rocket.Chat.Electron/pull/3700', null],
  ])('reads %p as pull request %p', (input, expected) => {
    expect(parsePullRequestInput(input)).toBe(expected);
  });

  it('turns the feature on from its toggle', () => {
    const dispatch = renderUpdates({ isPullRequestUpdatesEnabled: false });
    expect(
      screen.queryByPlaceholderText(
        'settings.options.pullRequestUpdates.placeholder'
      )
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox'));
    expect(dispatch).toHaveBeenCalledWith({
      type: UPDATES_PULL_REQUEST_UPDATES_TOGGLED,
      payload: true,
    });
  });

  it('is off and locked when an administrator manages updates', () => {
    renderUpdates({ isEachUpdatesSettingConfigurable: false });
    expect(screen.getByRole('checkbox')).toBeDisabled();
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(
      screen.getByText('settings.options.pullRequestUpdates.unavailable')
    ).toBeInTheDocument();
  });

  it('reads the listed pull requests again and adds a typed one', () => {
    const dispatch = renderUpdates();
    expect(dispatch).toHaveBeenCalledWith({
      type: UPDATES_PULL_REQUESTS_REFRESH_REQUESTED,
    });

    fireEvent.change(
      screen.getByPlaceholderText(
        'settings.options.pullRequestUpdates.placeholder'
      ),
      { target: { value: '#3700' } }
    );
    fireEvent.click(
      screen.getByText('settings.options.pullRequestUpdates.add')
    );
    expect(dispatch).toHaveBeenCalledWith({
      type: UPDATES_PULL_REQUEST_TRACKED,
      payload: 3700,
    });
  });

  it('switches to a build, and offers no switch without one', () => {
    const dispatch = renderUpdates({
      trackedPullRequests: [
        {
          number: 3700,
          pullRequest: { title: 'Agent panel', state: 'open' },
          build: { version: '4.19.0-pr.3700.2190' },
        },
        { number: 3710, build: null },
        { number: 3720, build: { version: '4.19.0-pr.3720.5' } },
      ],
      updateChannel: 'pr-3720',
    });

    const withBuild = within(screen.getByRole('group', { name: '#3700' }));
    expect(withBuild.getByText('Agent panel')).toBeInTheDocument();
    fireEvent.click(
      withBuild.getByText('settings.options.pullRequestUpdates.switch')
    );
    expect(dispatch).toHaveBeenCalledWith({
      type: ABOUT_DIALOG_UPDATE_CHANNEL_CHANGED,
      payload: 'pr-3700',
    });

    const withoutBuild = within(screen.getByRole('group', { name: '#3710' }));
    expect(
      withoutBuild.getByText('settings.options.pullRequestUpdates.noBuild')
    ).toBeInTheDocument();
    expect(
      withoutBuild
        .getByText('settings.options.pullRequestUpdates.switch')
        .closest('button')
    ).toBeDisabled();

    expect(
      within(screen.getByRole('group', { name: '#3720' })).getByText(
        'settings.options.pullRequestUpdates.current'
      )
    ).toBeInTheDocument();
  });
});
