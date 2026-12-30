import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';

import type { E2EESearchServerIndexStats } from '../../../../e2eeSearch/types';
import { SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED } from '../../../actions';
import {
  E2EE_SEARCH_INDEX_STATS_REFRESH_MS,
  E2EE_SEARCH_WARNING_FOLLOW_MS,
  E2eeSearchIndexStats,
} from './E2eeSearchIndexStats';

const dispatchMock = jest.fn();
let stats: E2EESearchServerIndexStats[] | null = null;
let requestedSection: { id: string } | null = null;
let texts: Record<string, string> = {};
const scrollIntoView = jest.fn();

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      texts[key] ?? (options ? `${key} ${JSON.stringify(options)}` : key),
  }),
}));

jest.mock('react-redux', () => ({
  useSelector: (selector: (state: unknown) => unknown) =>
    selector({
      e2eeSearchIndexStats: stats,
      settingsWindowRequestedSection: requestedSection,
    }),
}));

jest.mock('../../../../store', () => ({
  dispatch: (...args: unknown[]) => dispatchMock(...args),
}));

const key = 'settings.options.e2eeSearchIndexStats';

describe('E2eeSearchIndexStats', () => {
  beforeEach(() => {
    dispatchMock.mockClear();
    stats = null;
    requestedSection = null;
    texts = {};
    scrollIntoView.mockClear();
    // jsdom has no layout, so it does not implement scrollIntoView.
    Element.prototype.scrollIntoView = scrollIntoView;
  });

  it('asks the main process for the stats when it mounts', () => {
    render(<E2eeSearchIndexStats />);
    expect(dispatchMock).toHaveBeenCalledWith({
      type: SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED,
    });
  });

  it('shows docs, size and the encryption on disk for each server', () => {
    stats = [
      {
        serverUrl: 'https://a.example.com',
        users: 1,
        docs: 20,
        bytesOnDisk: 4096,
      },
      { users: 1, bytesOnDisk: 300 },
    ];
    render(<E2eeSearchIndexStats />);

    expect(screen.getByText('https://a.example.com')).toBeInTheDocument();
    expect(
      screen.getByText(
        `${key}.messages {"count":20} · ${key}.onDisk {"size":4096} · ${key}.encrypted`
      )
    ).toBeInTheDocument();
    expect(screen.getByText(`${key}.removedServer`)).toBeInTheDocument();
    expect(
      screen.getByText(`${key}.onDisk {"size":300} · ${key}.encrypted`)
    ).toBeInTheDocument();
  });

  it('shows a row for each removed server, with no duplicate key', () => {
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    stats = [
      { users: 1, bytesOnDisk: 300 },
      { users: 2, bytesOnDisk: 500 },
    ];
    try {
      render(<E2eeSearchIndexStats />);

      expect(screen.getAllByText(`${key}.removedServer`)).toHaveLength(2);
      expect(
        consoleError.mock.calls.some((call) =>
          String(call[0]).includes('same key')
        )
      ).toBe(false);
    } finally {
      consoleError.mockRestore();
    }
  });

  // A closed index is an encrypted snapshot, so the count is not known. The
  // line must not read as "no index".
  it('tells the user when the count of a closed index shows', () => {
    stats = [
      {
        serverUrl: 'https://a.example.com',
        users: 1,
        bytesOnDisk: 4096,
      },
    ];
    render(<E2eeSearchIndexStats />);

    expect(
      screen.getByText(
        `${key}.countWhenOpen · ${key}.onDisk {"size":4096} · ${key}.encrypted`
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(`${key}.notLoaded`))).toBeNull();
  });

  describe('while it is shown', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('asks for the stats again at a fixed rate, and stops when it closes', () => {
      const { unmount } = render(<E2eeSearchIndexStats />);
      expect(dispatchMock).toHaveBeenCalledTimes(1);

      act(() => {
        jest.advanceTimersByTime(E2EE_SEARCH_INDEX_STATS_REFRESH_MS);
      });
      expect(dispatchMock).toHaveBeenCalledTimes(2);
      act(() => {
        jest.advanceTimersByTime(E2EE_SEARCH_INDEX_STATS_REFRESH_MS);
      });
      expect(dispatchMock).toHaveBeenCalledTimes(3);
      expect(dispatchMock).toHaveBeenLastCalledWith({
        type: SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED,
      });

      unmount();
      act(() => {
        jest.advanceTimersByTime(E2EE_SEARCH_INDEX_STATS_REFRESH_MS * 3);
      });
      expect(dispatchMock).toHaveBeenCalledTimes(3);
    });
  });

  it('says so when there is no index', () => {
    stats = [];
    render(<E2eeSearchIndexStats />);
    expect(screen.getByText(`${key}.empty`)).toBeInTheDocument();
  });

  it('tells the user what to do when the native module did not load', () => {
    stats = [
      {
        serverUrl: 'https://a.example.com',
        users: 1,
        docs: 3,
        bytesOnDisk: 10,
        store: 'snapshot',
        limitedReason: 'native-module-unavailable',
      },
    ];
    render(<E2eeSearchIndexStats />);
    expect(
      screen.getByText(`${key}.limit.native-module-unavailable`)
    ).toBeInTheDocument();
  });

  it.each([
    'no-encryption',
    'basic-text-backend',
    'keychain-timeout',
    'hard-coded-wrap',
    'user-limit',
  ] as const)(
    'warns that local search is off and how to fix it for %s',
    (unavailable) => {
      stats = [
        {
          serverUrl: 'https://a.example.com',
          users: 0,
          bytesOnDisk: 0,
          unavailable,
        },
      ];
      render(<E2eeSearchIndexStats />);
      expect(
        screen.getByText(`${key}.unavailable.${unavailable}`)
      ).toBeInTheDocument();
      // No index exists, so no line claims one on disk.
      expect(screen.queryByText(new RegExp(`${key}.encrypted`))).toBeNull();
    }
  );

  describe('in a snap', () => {
    beforeEach(() => {
      process.env.SNAP = '/snap/rocketchat-desktop/x1';
    });

    afterEach(() => {
      delete process.env.SNAP;
    });

    // In a snap, a keyring that is installed and unlocked is still out of
    // reach until the user connects the interface.
    it.each(['basic-text-backend', 'hard-coded-wrap'] as const)(
      'tells the user to connect the snap interface for %s',
      (unavailable) => {
        stats = [
          {
            serverUrl: 'https://a.example.com',
            users: 0,
            bytesOnDisk: 0,
            unavailable,
          },
        ];
        render(<E2eeSearchIndexStats />);
        expect(screen.getByText(`${key}.unavailable.snap`)).toBeInTheDocument();
      }
    );

    it.each(['rocketchat-desktop', 'acme-chat'])(
      'shows the command for the snap %s as code',
      (snapName) => {
        const command = `sudo snap connect ${snapName}:password-manager-service`;
        texts = {
          [`${key}.unavailable.snap`]: `Run ${command} in a terminal.`,
        };
        stats = [
          {
            serverUrl: 'https://a.example.com',
            users: 0,
            bytesOnDisk: 0,
            unavailable: 'basic-text-backend',
          },
        ];
        render(<E2eeSearchIndexStats />);
        expect(screen.getByText(command).tagName).toBe('CODE');
      }
    );

    it('keeps the keyring prompt advice for a timeout', () => {
      stats = [
        {
          serverUrl: 'https://a.example.com',
          users: 0,
          bytesOnDisk: 0,
          unavailable: 'keychain-timeout',
        },
      ];
      render(<E2eeSearchIndexStats />);
      expect(
        screen.getByText(`${key}.unavailable.keychain-timeout`)
      ).toBeInTheDocument();
    });
  });

  describe('scroll to the warning', () => {
    const refused: E2EESearchServerIndexStats = {
      serverUrl: 'https://a.example.com',
      users: 0,
      bytesOnDisk: 0,
      unavailable: 'keychain-timeout',
    };

    it('scrolls once when the page opens with a warning', () => {
      stats = [refused];
      const { rerender } = render(<E2eeSearchIndexStats />);
      expect(scrollIntoView).toHaveBeenCalledTimes(1);

      stats = [{ ...refused }];
      rerender(<E2eeSearchIndexStats />);
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
    });

    // Measured in the app: the warning is in view at the first render, then
    // the room list and the pace fields load above it and push it down.
    it('follows the warning while the content above it loads', () => {
      jest.useFakeTimers();
      let top = 165;
      const offsetTop = jest
        .spyOn(HTMLElement.prototype, 'offsetTop', 'get')
        .mockImplementation(() => top);
      try {
        stats = [refused];
        render(<E2eeSearchIndexStats />);
        expect(scrollIntoView).toHaveBeenCalledTimes(1);

        top = 1337;
        act(() => {
          jest.advanceTimersByTime(100);
        });
        expect(scrollIntoView).toHaveBeenCalledTimes(2);

        act(() => {
          jest.advanceTimersByTime(E2EE_SEARCH_WARNING_FOLLOW_MS);
        });
        top = 2000;
        act(() => {
          jest.advanceTimersByTime(E2EE_SEARCH_WARNING_FOLLOW_MS);
        });
        expect(scrollIntoView).toHaveBeenCalledTimes(2);
      } finally {
        offsetTop.mockRestore();
        jest.useRealTimers();
      }
    });

    it('scrolls again on a new link from a workspace', () => {
      stats = [refused];
      const { rerender } = render(<E2eeSearchIndexStats />);
      requestedSection = { id: 'localSearch' };
      rerender(<E2eeSearchIndexStats />);
      expect(scrollIntoView).toHaveBeenCalledTimes(2);
    });

    it('does not move the page for a warning that comes later', () => {
      stats = [];
      const { rerender } = render(<E2eeSearchIndexStats />);
      stats = [refused];
      rerender(<E2eeSearchIndexStats />);
      expect(
        screen.getByText(`${key}.unavailable.keychain-timeout`)
      ).toBeInTheDocument();
      expect(scrollIntoView).not.toHaveBeenCalled();
    });
  });

  it('shows no limit line when the index is not limited', () => {
    stats = [
      {
        serverUrl: 'https://a.example.com',
        users: 1,
        docs: 3,
        bytesOnDisk: 10,
      },
    ];
    render(<E2eeSearchIndexStats />);
    expect(screen.queryByText(new RegExp(`${key}.limit`))).toBeNull();
    expect(screen.queryByText(new RegExp(`${key}.unavailable`))).toBeNull();
  });
});
