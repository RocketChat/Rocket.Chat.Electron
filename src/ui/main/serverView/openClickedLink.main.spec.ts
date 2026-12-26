import type { WebContents } from 'electron';

import { isProtocolAllowed } from '../../../navigation/main';
import { openExternal } from '../../../utils/browserLauncher';
import { openClickedLink, setWorkspaceLinkHandler } from './openClickedLink';

jest.mock('../../../navigation/main', () => ({ isProtocolAllowed: jest.fn() }));
jest.mock('../../../utils/browserLauncher', () => ({
  openExternal: jest.fn(),
}));

const page = { getURL: () => 'https://chat.example.com/home' } as WebContents;
const LINK = 'rocketchat://room?host=chat.example.com&path=channel/general';

describe('openClickedLink', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setWorkspaceLinkHandler(() => false);
  });

  it('asks nothing and opens nothing outside for a link that the app opens', async () => {
    setWorkspaceLinkHandler(() => true);

    await openClickedLink(LINK, page);

    expect(isProtocolAllowed).not.toHaveBeenCalled();
    expect(openExternal).not.toHaveBeenCalled();
  });

  it.each([
    [true, 1],
    [false, 0],
  ])(
    'opens another link outside when allowed is %s',
    async (allowed, calls) => {
      (isProtocolAllowed as jest.Mock).mockResolvedValue(allowed);

      await openClickedLink(LINK, page);

      expect(isProtocolAllowed).toHaveBeenCalledWith(LINK);
      expect(openExternal).toHaveBeenCalledTimes(calls);
    }
  );
});
