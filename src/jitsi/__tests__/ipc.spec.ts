import type { isJitsiServerAllowed as isJitsiServerAllowedType } from '../main';

const mockHandle = jest.fn();
const mockListen = jest.fn();
const mockGetSources = jest.fn();

jest.mock('../../ipc/main', () => ({
  handle: (...args: unknown[]) => mockHandle(...args),
}));

jest.mock('../../store', () => ({
  listen: (...args: unknown[]) => mockListen(...args),
}));

const mockAllowHandedOutSource = jest.fn();

jest.mock('../../screenSharing/screenCaptureRequests', () => ({
  allowHandedOutSource: (...args: unknown[]) =>
    mockAllowHandedOutSource(...args),
}));

jest.mock('../main', () => ({
  isJitsiServerAllowed: jest.fn(),
}));

jest.mock('electron', () => ({
  desktopCapturer: {
    getSources: (...args: unknown[]) => mockGetSources(...args),
  },
}));

type Handler = (
  webContents: { getURL: () => string },
  args: [unknown, string]
) => Promise<unknown>;

describe('jitsi/ipc', () => {
  const callFrom = (
    url: string,
    claimedOrigin = url,
    page = { getURL: () => url }
  ) => (mockHandle.mock.calls[0][1] as Handler)(page, [{}, claimedOrigin]);

  let isJitsiServerAllowedMock: jest.MockedFunction<
    typeof isJitsiServerAllowedType
  >;

  beforeEach(async () => {
    jest.resetModules();
    mockHandle.mockClear();
    mockListen.mockClear();
    mockAllowHandedOutSource.mockClear();
    mockGetSources.mockReset();
    mockGetSources.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);

    const { isJitsiServerAllowed } = await import('../main');
    isJitsiServerAllowedMock = isJitsiServerAllowed as jest.MockedFunction<
      typeof isJitsiServerAllowedType
    >;
    isJitsiServerAllowedMock.mockResolvedValue({
      allowed: false,
      dontAskAgain: false,
    });

    const { handleJitsiDesktopCapturerGetSources } = await import('../ipc');
    handleJitsiDesktopCapturerGetSources();
  });

  it('returns no sources when permission is denied', async () => {
    await expect(callFrom('https://a.example/room')).resolves.toEqual([]);
    expect(isJitsiServerAllowedMock).toHaveBeenCalledWith(
      'https://a.example/room'
    );
    expect(mockGetSources).not.toHaveBeenCalled();
    expect(mockAllowHandedOutSource).not.toHaveBeenCalled();
  });

  it('returns sources on the same call the user allows', async () => {
    isJitsiServerAllowedMock.mockResolvedValueOnce({
      allowed: true,
      dontAskAgain: false,
    });

    const url = 'https://a.example/room';
    const page = { getURL: () => url };
    await expect(callFrom(url, url, page)).resolves.toHaveLength(2);
    const [[allowedPage, allowedUrl]] = mockAllowHandedOutSource.mock.calls;
    // The runner cannot report a failed comparison of objects with functions.
    expect(allowedPage === page).toBe(true);
    expect(allowedUrl).toBe(url);
    await callFrom('https://a.example/other');
    expect(isJitsiServerAllowedMock).toHaveBeenCalledTimes(1);
  });

  it('asks again for another server after one was allowed', async () => {
    isJitsiServerAllowedMock.mockResolvedValueOnce({
      allowed: true,
      dontAskAgain: false,
    });
    await callFrom('https://a.example/room');

    await expect(callFrom('https://b.example/room')).resolves.toEqual([]);
    expect(isJitsiServerAllowedMock).toHaveBeenLastCalledWith(
      'https://b.example/room'
    );
  });

  it('ignores the origin the page claims', async () => {
    isJitsiServerAllowedMock.mockResolvedValueOnce({
      allowed: true,
      dontAskAgain: false,
    });
    await callFrom('https://a.example/room');

    await callFrom('https://b.example/room', 'https://a.example');
    expect(isJitsiServerAllowedMock).toHaveBeenCalledTimes(2);
  });

  it('asks again after the permissions are cleared', async () => {
    isJitsiServerAllowedMock.mockResolvedValueOnce({
      allowed: true,
      dontAskAgain: false,
    });
    await callFrom('https://a.example/room');

    (mockListen.mock.calls[0][1] as () => void)();
    await callFrom('https://a.example/room');
    expect(isJitsiServerAllowedMock).toHaveBeenCalledTimes(2);
  });

  it('asks once when two calls arrive before the answer', async () => {
    isJitsiServerAllowedMock.mockResolvedValueOnce({
      allowed: true,
      dontAskAgain: false,
    });

    const results = await Promise.all([
      callFrom('https://a.example/room'),
      callFrom('https://a.example/room'),
    ]);

    expect(isJitsiServerAllowedMock).toHaveBeenCalledTimes(1);
    expect(results).toEqual([expect.any(Array), expect.any(Array)]);
    expect(mockGetSources).toHaveBeenCalledTimes(2);
  });
});
