const mockListen = jest.fn();
const mockOpenExternal = jest.fn();
const mockFromId = jest.fn();

jest.mock('electron', () => ({
  session: {},
  webContents: { fromId: (...args: unknown[]) => mockFromId(...args) },
}));

jest.mock('../../documentViewerWindow/ipc', () => ({
  isOpenDocument: () => true,
  isDocumentViewerGuest: () => true,
}));

jest.mock('../../ipc/main', () => ({ handle: jest.fn() }));

jest.mock('../../store', () => ({
  dispatch: jest.fn(),
  select: jest.fn(),
  listen: (...args: unknown[]) => mockListen(...args),
}));

jest.mock('../../utils/browserLauncher', () => ({
  openExternal: (...args: unknown[]) => mockOpenExternal(...args),
}));

describe('documentViewer/ipc PDF viewer navigation', () => {
  let navigate: (url: string) => { preventDefault: jest.Mock };

  beforeEach(async () => {
    jest.useFakeTimers();
    jest.resetModules();
    mockListen.mockClear();
    mockOpenExternal.mockClear();

    let onWillNavigate: (event: unknown, url: string) => void = () => {};
    mockFromId.mockReturnValue({
      getURL: () => 'https://chat.example/file.pdf',
      on: (_name: string, listener: typeof onWillNavigate) => {
        onWillNavigate = listener;
      },
    });

    const { startDocumentViewerHandler } = await import('../ipc');
    startDocumentViewerHandler();
    await mockListen.mock.calls[0][1]({ payload: { WebContentsId: 1 } });

    navigate = (url) => {
      const event = { preventDefault: jest.fn() };
      onWillNavigate(event, url);
      jest.runAllTimers();
      return event;
    };
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('opens web links in the browser', () => {
    expect(navigate('https://example.com/').preventDefault).toHaveBeenCalled();
    expect(mockOpenExternal).toHaveBeenCalledWith('https://example.com/');
  });

  it.each(['file:///Applications/Calculator.app', 'data:text/html,x'])(
    'blocks %s without opening it',
    (url) => {
      expect(navigate(url).preventDefault).toHaveBeenCalled();
      expect(mockOpenExternal).not.toHaveBeenCalled();
    }
  );
});
