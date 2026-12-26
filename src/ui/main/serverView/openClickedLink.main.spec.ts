import { isProtocolAllowed } from '../../../navigation/main';
import { openExternal } from '../../../utils/browserLauncher';
import { openClickedLink, setAppLinkHandler } from './openClickedLink';

jest.mock('../../../navigation/main', () => ({ isProtocolAllowed: jest.fn() }));
jest.mock('../../../utils/browserLauncher', () => ({
  openExternal: jest.fn(),
}));

const LINK = 'rocketchat://room?host=chat.example.com&path=channel/general';

describe('openClickedLink', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setAppLinkHandler(() => false);
  });

  it('asks nothing and opens nothing outside for a link that the app opens', async () => {
    setAppLinkHandler(() => true);

    await openClickedLink(LINK);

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

      await openClickedLink(LINK);

      expect(isProtocolAllowed).toHaveBeenCalledWith(LINK);
      expect(openExternal).toHaveBeenCalledTimes(calls);
    }
  );
});
