import { borrowRocketchatLinksForLogin } from '../../deepLinks/rocketchatLinks';
import { handle } from '../../ipc/main';
import { openExternal } from '../../utils/browserLauncher';
import { startBrowserHandler } from '../ipc';

jest.mock('electron', () => ({
  app: {},
}));

jest.mock('../../utils/browserLauncher', () => ({
  openExternal: jest.fn(),
}));

jest.mock('../../ipc/main', () => ({ handle: jest.fn() }));

jest.mock('../../deepLinks/rocketchatLinks', () => ({
  borrowRocketchatLinksForLogin: jest.fn(),
}));

const mockedHandle = jest.mocked(handle);

describe('browser/ipc', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedHandle.mockClear();
  });

  it('registers browser/open-url handler', () => {
    startBrowserHandler();
    expect(mockedHandle).toHaveBeenCalledWith(
      'browser/open-url',
      expect.any(Function)
    );
  });

  it('opens http urls through openExternal', async () => {
    startBrowserHandler();
    const handler = mockedHandle.mock.calls[0][1];

    await handler({} as any, 'https://example.com/path');
    expect(openExternal).toHaveBeenCalledWith('https://example.com/path');
  });

  it('opens https urls through openExternal', async () => {
    startBrowserHandler();
    const handler = mockedHandle.mock.calls[0][1];

    await handler({} as any, 'https://example.org');
    expect(openExternal).toHaveBeenCalledWith('https://example.org/');
  });

  it('gets ready for the login link before the browser opens', async () => {
    const calls: string[] = [];
    jest
      .mocked(borrowRocketchatLinksForLogin)
      .mockImplementation(async (url) => {
        await Promise.resolve();
        calls.push(`links for ${url}`);
      });
    jest.mocked(openExternal).mockImplementation(async (url) => {
      calls.push(`open ${url}`);
    });
    startBrowserHandler();
    const url = 'https://example.com/home?loginClient=desktop';

    await mockedHandle.mock.calls[0][1]({} as any, url);
    expect(calls).toEqual([`links for ${url}`, `open ${url}`]);
  });

  it('ignores non-http urls', async () => {
    startBrowserHandler();
    const handler = mockedHandle.mock.calls[0][1];

    await handler({} as any, 'ftp://example.com');
    expect(openExternal).not.toHaveBeenCalled();
  });

  it('ignores invalid urls', async () => {
    startBrowserHandler();
    const handler = mockedHandle.mock.calls[0][1];

    await handler({} as any, '://bad');
    expect(openExternal).not.toHaveBeenCalled();
  });
});
