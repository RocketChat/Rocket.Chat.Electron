import '@testing-library/jest-dom';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { E2eeSearchSettings } from '.';
import { DEFAULT_E2EE_SEARCH_SETTINGS } from '../../../../../e2eeSearch/settings';
import type {
  E2EESearchServerIndexStats,
  E2EESearchServerSettings,
} from '../../../../../e2eeSearch/types';
import { RoomsField } from './RoomsField';

const invokeMock = jest.fn();
let servers: E2EESearchServerSettings[] = [];
let indexStats: E2EESearchServerIndexStats[] | null = null;
let workspaces: { url: string }[] = [];

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { date?: string }) =>
      options?.date ? `${key} ${options.date}` : key,
    i18n: { language: 'en' },
  }),
}));

jest.mock('react-redux', () => ({
  useSelector: (selector: (state: unknown) => unknown) =>
    selector({
      e2eeSearchSettingsRevision: 0,
      e2eeSearchIndexStats: indexStats,
      servers: workspaces,
    }),
}));

jest.mock('../../../../../ipc/renderer', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

const key = 'settings.options.e2eeSearchSettings';
const serverUrl = 'https://a.example/';

const server = (
  overrides: Partial<E2EESearchServerSettings> = {}
): E2EESearchServerSettings => ({
  serverUrl,
  title: 'Workspace A',
  userId: 'u1',
  settings: { ...DEFAULT_E2EE_SEARCH_SETTINGS, rooms: [] },
  ...overrides,
});

const updates = () =>
  invokeMock.mock.calls
    .filter(([channel]) => channel === 'e2ee-search-settings/update')
    .map(([, url, userId, patch]) => [url, userId, patch]);

describe('E2eeSearchSettings', () => {
  beforeEach(() => {
    servers = [];
    indexStats = null;
    workspaces = [];
    invokeMock.mockReset();
    invokeMock.mockImplementation(async (channel: string) =>
      channel === 'e2ee-search-settings/get' ? servers : undefined
    );
  });

  it('asks the user to sign in when the workspace has no user yet', async () => {
    servers = [server({ userId: undefined })];
    render(<E2eeSearchSettings />);

    expect(await screen.findByText(`${key}.signIn`)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('turns the opt-in on for the workspace', async () => {
    servers = [server()];
    render(<E2eeSearchSettings />);

    fireEvent.click(await screen.findByRole('checkbox'));

    expect(updates()).toEqual([[serverUrl, 'u1', { enabled: true }]]);
    expect(screen.queryByText(`${key}.rooms.title`)).not.toBeInTheDocument();
  });

  it('lists the indexed rooms by name and removes one', async () => {
    servers = [
      server({
        settings: {
          ...DEFAULT_E2EE_SEARCH_SETTINGS,
          enabled: true,
          rooms: ['r1', 'gone'],
        },
        rooms: [
          { rid: 'r1', name: 'Room one' },
          { rid: 'r2', name: 'Room two' },
        ],
      }),
    ];
    render(<E2eeSearchSettings />);

    expect(await screen.findByText('Room one')).toBeInTheDocument();
    expect(screen.getByText(`${key}.rooms.left`)).toBeInTheDocument();

    fireEvent.click(screen.getAllByText(`${key}.rooms.remove`)[0]);

    expect(updates()).toEqual([[serverUrl, 'u1', { removeRooms: ['r1'] }]]);
  });

  it('shows the id of a listed room with no name, not that the user left it', async () => {
    servers = [
      server({
        settings: {
          ...DEFAULT_E2EE_SEARCH_SETTINGS,
          enabled: true,
          rooms: ['r1'],
        },
        rooms: [{ rid: 'r1', name: '' }],
      }),
    ];
    render(<E2eeSearchSettings />);

    expect(await screen.findByText('r1')).toBeInTheDocument();
    expect(screen.queryByText(`${key}.rooms.left`)).not.toBeInTheDocument();
  });

  it('cannot add a picked room that the list no longer offers', async () => {
    const offered = server({
      settings: { ...DEFAULT_E2EE_SEARCH_SETTINGS, enabled: true, rooms: [] },
      rooms: [{ rid: 'r1', name: 'Room one' }],
    });
    const update = jest.fn(async () => undefined);
    const view = render(<RoomsField server={offered} update={update} />);
    // The picker filters the rooms by the typed text.
    const filter = screen.getByPlaceholderText(`${key}.rooms.addPlaceholder`);
    fireEvent.click(filter);
    fireEvent.change(filter, { target: { value: 'one' } });
    fireEvent.mouseDown(
      // The popup opens late on slow CI runners (arm64 with coverage).
      await screen.findByRole('option', { name: 'Room one' }, { timeout: 3000 })
    );
    const add = screen.getByRole('button', { name: `${key}.rooms.add` });
    expect(add).toBeEnabled();

    // A page added the room, so the list does not offer it any more.
    view.rerender(
      <RoomsField
        server={{
          ...offered,
          settings: { ...offered.settings, rooms: ['r1'] },
        }}
        update={update}
      />
    );

    expect(add).toBeDisabled();
  });

  it('drops the row of a workspace that the user removed', async () => {
    servers = [server()];
    workspaces = [{ url: serverUrl }];
    const view = render(<E2eeSearchSettings />);
    expect(await screen.findByText('Workspace A')).toBeInTheDocument();

    servers = [];
    workspaces = [];
    view.rerender(<E2eeSearchSettings />);

    await waitFor(() =>
      expect(screen.queryByText('Workspace A')).not.toBeInTheDocument()
    );
  });

  it('saves a pace value in range and drops one out of range', async () => {
    servers = [
      server({
        settings: { ...DEFAULT_E2EE_SEARCH_SETTINGS, enabled: true, rooms: [] },
      }),
    ];
    render(<E2eeSearchSettings />);

    const pageSize = await screen.findByLabelText(`${key}.pace.pageSize.title`);
    fireEvent.change(pageSize, { target: { value: '500' } });
    fireEvent.blur(pageSize);
    expect(updates()).toEqual([]);
    expect(pageSize).toHaveValue(100);

    fireEvent.change(pageSize, { target: { value: '50' } });
    fireEvent.blur(pageSize);
    expect(updates()).toEqual([[serverUrl, 'u1', { pageSize: 50 }]]);
  });

  it('shows the saved value when the main process refuses a pace value', async () => {
    const settings = {
      ...DEFAULT_E2EE_SEARCH_SETTINGS,
      enabled: true,
      rooms: [],
    };
    servers = [server({ settings })];
    invokeMock.mockImplementation(async (channel: string) =>
      channel === 'e2ee-search-settings/get' ? servers : settings
    );
    render(<E2eeSearchSettings />);

    const minimum = await screen.findByLabelText(
      `${key}.pace.backoffMinSeconds.title`
    );
    // The first render settles before the change, or it resets the draft.
    await act(async () => undefined);
    fireEvent.change(minimum, { target: { value: '700' } });
    fireEvent.blur(minimum);

    expect(updates()).toEqual([[serverUrl, 'u1', { backoffMinSeconds: 700 }]]);
    await waitFor(() =>
      expect(minimum).toHaveValue(settings.backoffMinSeconds)
    );
  });

  it('shows the saved value when the change does not reach the main process', async () => {
    servers = [
      server({
        settings: { ...DEFAULT_E2EE_SEARCH_SETTINGS, enabled: true, rooms: [] },
      }),
    ];
    invokeMock.mockImplementation(async (channel: string) => {
      if (channel === 'e2ee-search-settings/get') return servers;
      throw new Error('not allowed');
    });
    render(<E2eeSearchSettings />);

    const pageSize = await screen.findByLabelText(`${key}.pace.pageSize.title`);
    await act(async () => undefined);
    fireEvent.change(pageSize, { target: { value: '50' } });
    expect(pageSize).toHaveValue(50);
    fireEvent.blur(pageSize);

    await waitFor(() => expect(pageSize).toHaveValue(100));
  });

  it('keeps an edit that the user made while a save runs', async () => {
    const settings = {
      ...DEFAULT_E2EE_SEARCH_SETTINGS,
      enabled: true,
      rooms: [],
    };
    servers = [server({ settings })];
    let answerSave: (saved: unknown) => void = () => undefined;
    invokeMock.mockImplementation((channel: string) =>
      channel === 'e2ee-search-settings/get'
        ? Promise.resolve(servers)
        : new Promise((resolve) => {
            answerSave = resolve;
          })
    );
    render(<E2eeSearchSettings />);

    const pageSize = await screen.findByLabelText(`${key}.pace.pageSize.title`);
    await act(async () => undefined);
    fireEvent.change(pageSize, { target: { value: '50' } });
    fireEvent.blur(pageSize);
    fireEvent.change(pageSize, { target: { value: '60' } });
    await act(async () => answerSave({ ...settings, pageSize: 50 }));

    expect(pageSize).toHaveValue(60);
  });

  it('shows the indexing status of each room, or how to see it', async () => {
    const settings = {
      ...DEFAULT_E2EE_SEARCH_SETTINGS,
      enabled: true,
      rooms: ['r1', 'r2', 'r3'],
    };
    servers = [server({ settings })];
    const { unmount } = render(<E2eeSearchSettings />);
    expect(
      await screen.findByText(`${key}.rooms.status.unavailable`)
    ).toBeInTheDocument();
    unmount();

    servers = [
      server({
        settings,
        roomStatus: {
          r1: { done: true },
          r2: { done: false, since: 1700000000000 },
          r3: { done: false },
        },
      }),
    ];
    render(<E2eeSearchSettings />);
    expect(
      await screen.findByText(`${key}.rooms.status.done`)
    ).toBeInTheDocument();
    expect(
      screen.getByText(new RegExp(`^${key}.rooms.status.since `))
    ).toBeInTheDocument();
    expect(screen.getByText(`${key}.rooms.status.waiting`)).toBeInTheDocument();
    expect(
      screen.queryByText(`${key}.rooms.status.unavailable`)
    ).not.toBeInTheDocument();
  });

  // A backfill that stopped at the history depth or the message limit must
  // not read as a complete index.
  it('says when older messages of a room are past the history limit', async () => {
    servers = [
      server({
        settings: {
          ...DEFAULT_E2EE_SEARCH_SETTINGS,
          enabled: true,
          rooms: ['r1'],
        },
        roomStatus: { r1: { done: true, limitedSince: 1700000000000 } },
      }),
    ];
    render(<E2eeSearchSettings />);

    const expected = new Date(1700000000000).toLocaleString('en', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    expect(
      await screen.findByText(`${key}.rooms.status.limited ${expected}`)
    ).toBeInTheDocument();
    expect(
      screen.queryByText(`${key}.rooms.status.done`)
    ).not.toBeInTheDocument();
  });

  // The user already opened the workspace and unlocked it, so the room list
  // must not ask for that again.
  it('shows no room status when the keyring refused the open', async () => {
    servers = [
      server({
        settings: {
          ...DEFAULT_E2EE_SEARCH_SETTINGS,
          enabled: true,
          rooms: ['r1'],
        },
        rooms: [{ rid: 'r1', name: 'Room one' }],
      }),
    ];
    indexStats = [
      {
        serverUrl,
        users: 0,
        bytesOnDisk: 0,
        unavailable: 'keychain-timeout',
      },
    ];
    render(<E2eeSearchSettings />);

    expect(await screen.findByText('Room one')).toBeInTheDocument();
    expect(
      screen.queryByText(`${key}.rooms.status.unavailable`)
    ).not.toBeInTheDocument();
  });
});
