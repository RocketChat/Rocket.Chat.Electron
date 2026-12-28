import type { WebContents } from 'electron';

import { listen } from '../../store';
import type { RootAction } from '../../store/actions';
import {
  CLEAR_CACHE_DIALOG_DELETE_LOGIN_DATA_CLICKED,
  WEBVIEW_USER_LOGGED_IN,
} from '../../ui/actions';
import { getWebContentsByServerUrl } from '../../ui/main/serverView';
import { handleUserLoggedOutDataClearing } from '../cache';

jest.mock('electron', () => ({
  webContents: {
    fromId: jest.fn(),
  },
}));

jest.mock('../../store', () => ({
  listen: jest.fn(),
}));

jest.mock('../../ui/main/serverView', () => ({
  getWebContentsByServerUrl: jest.fn(),
}));

// The Clear cache dialog's "Delete login session" wipes and reloads the page,
// and the reloaded page then reports a logout.
describe('servers/cache after "Delete login session"', () => {
  const mockListen = listen as unknown as jest.Mock<
    () => void,
    [string, (action: RootAction) => void]
  >;

  const url = 'https://open.rocket.chat/';

  const guestWebContents = {
    id: 7,
    session: {
      clearCache: jest.fn().mockResolvedValue(undefined),
      clearStorageData: jest.fn().mockResolvedValue(undefined),
    },
    reloadIgnoringCache: jest.fn(),
  } as unknown as WebContents;

  const dispatch = async (action: RootAction) => {
    const entry = mockListen.mock.calls.find(([type]) => type === action.type);
    await entry?.[1](action);
  };

  const dispatchUserLoggedIn = (userLoggedIn: boolean) =>
    dispatch({
      type: WEBVIEW_USER_LOGGED_IN,
      payload: { url, userLoggedIn },
    });

  beforeEach(() => {
    jest.clearAllMocks();
    (getWebContentsByServerUrl as jest.Mock).mockReturnValue(guestWebContents);
    handleUserLoggedOutDataClearing();
  });

  it('does not wipe and reload the login page a second time', async () => {
    await dispatchUserLoggedIn(true);
    await dispatch({
      type: CLEAR_CACHE_DIALOG_DELETE_LOGIN_DATA_CLICKED,
      payload: guestWebContents.id,
    });
    await dispatchUserLoggedIn(false);

    expect(guestWebContents.session.clearStorageData).not.toHaveBeenCalled();
    expect(guestWebContents.reloadIgnoringCache).not.toHaveBeenCalled();
  });

  it('still deletes the login data on the next logout by the user', async () => {
    await dispatchUserLoggedIn(true);
    await dispatch({
      type: CLEAR_CACHE_DIALOG_DELETE_LOGIN_DATA_CLICKED,
      payload: guestWebContents.id,
    });
    await dispatchUserLoggedIn(false);
    await dispatchUserLoggedIn(true);
    await dispatchUserLoggedIn(false);

    expect(guestWebContents.session.clearStorageData).toHaveBeenCalledTimes(1);
    expect(guestWebContents.reloadIgnoringCache).toHaveBeenCalledTimes(1);
  });
});
