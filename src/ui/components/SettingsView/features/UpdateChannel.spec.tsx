import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { createStore } from 'redux';

import { UpdateChannel } from './UpdateChannel';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, string>) =>
      options ? `${key} ${Object.values(options).join(' ')}` : key,
    i18n: { language: 'en' },
  }),
}));

const renderChannel = ({
  appVersion = '4.20.0',
  isEachUpdatesSettingConfigurable = true,
} = {}) => {
  const state = {
    appVersion,
    updateChannel: 'pr-3700',
    isDeveloperModeEnabled: true,
    isDeveloperModeEnabledOverride: null,
    isPullRequestUpdatesEnabled: true,
    isEachUpdatesSettingConfigurable,
    trackedPullRequests: [{ number: 3700 }],
  };
  render(
    <Provider store={createStore((current = state) => current)}>
      <UpdateChannel />
    </Provider>
  );
};

const pullRequestLabel = 'dialog.about.updateChannel.pullRequest 3700';

describe('UpdateChannel', () => {
  it('shows a saved pull request channel that the updater uses', () => {
    renderChannel();
    expect(screen.getByText(pullRequestLabel)).toBeInTheDocument();
  });

  it('shows the stable channel when update.json is forced, because the updater reads the release feed', () => {
    renderChannel({ isEachUpdatesSettingConfigurable: false });
    expect(screen.queryByText(pullRequestLabel)).not.toBeInTheDocument();
    expect(
      screen.getByText('dialog.about.updateChannel.latest')
    ).toBeInTheDocument();
  });

  it('keeps a pull request build on its own channel when update.json is forced', () => {
    renderChannel({
      appVersion: '4.20.0-pr.3700.12',
      isEachUpdatesSettingConfigurable: false,
    });
    expect(screen.getByText(pullRequestLabel)).toBeInTheDocument();
  });
});
