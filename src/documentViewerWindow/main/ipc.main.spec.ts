/**
 * Regression tests for the fix to `src/documentViewerWindow/ipc.ts`: a reused
 * window used to receive `DOCUMENT_CHANNEL` synchronously, racing the
 * renderer's listener registration whenever the page was still loading and
 * silently dropping the message. This file lives in `main/` (mirroring the
 * `videoCallWindow/main/ipc.main.spec.ts` convention) so it is discovered by
 * jest's main-process project — a flat `documentViewerWindow/ipc.main.spec.ts`
 * matches neither jest project and is silently never run.
 */

// ---------------------------------------------------------------------------
// `handle` / `listen` / `watch` capture from the store & ipc/main modules.
// ---------------------------------------------------------------------------
const handleRegistry = new Map<string, (...args: any[]) => any>();

jest.mock('../../ipc/main', () => ({
  handle: jest.fn((channel: string, cb: (...args: any[]) => any) => {
    handleRegistry.set(channel, cb);
    return () => handleRegistry.delete(channel);
  }),
}));

const listen = jest.fn((..._a: any[]) => undefined);
const select = jest.fn((..._a: any[]) => false);
const watch = jest.fn((..._a: any[]) => undefined);
jest.mock('../../store', () => ({
  listen: (...a: any[]) => listen(...a),
  select: (...a: any[]) => select(...a),
  watch: (...a: any[]) => watch(...a),
}));

jest.mock('../../app/main/app', () => ({
  packageJsonInformation: { productName: 'Rocket.Chat' },
}));

jest.mock('../../ui/main/rootWindow', () => ({
  getRootWindow: jest.fn(() =>
    Promise.resolve({
      getNormalBounds: () => ({ x: 0, y: 0, width: 1200, height: 800 }),
    })
  ),
}));

jest.mock('../../ui/main/secondaryWindowControls', () => ({
  watchWindowControls: jest.fn(),
}));

jest.mock('../../ui/main/secondaryWindowFocus', () => ({
  focusSecondaryWindow: jest.fn((browserWindow: any) => {
    if (browserWindow.isMinimized()) {
      browserWindow.restore();
    }
    browserWindow.show();
    browserWindow.focus();
  }),
}));

jest.mock('../../ui/main/secondaryWindowState', () => ({
  getSavedWindowBounds: jest.fn(() => undefined),
  watchWindowBounds: jest.fn(),
  onWindowBoundsReset: jest.fn(() => jest.fn()),
}));

jest.mock('../../ui/windowChrome/appearance', () => ({
  NOT_FULL_SCREENABLE: {},
  getTitleBarOptions: jest.fn(() => ({})),
}));

jest.mock('../saveDocument', () => ({
  saveDocument: jest.fn(),
}));

// ---------------------------------------------------------------------------
// electron mock: BrowserWindow records constructions and exposes captured
// event listeners, plus a controllable `loadFile` and `webContents.isLoading`.
// ---------------------------------------------------------------------------
type FakeWC = {
  isLoading: jest.Mock;
  send: jest.Mock;
  on: jest.Mock;
  once: jest.Mock;
  setWindowOpenHandler: jest.Mock;
  listeners: Record<string, Array<(...a: any[]) => void>>;
};

type FakeBW = {
  webContents: FakeWC;
  loadFile: jest.Mock;
  listeners: Record<string, Array<(...a: any[]) => void>>;
  isDestroyed: jest.Mock;
};

const createdWindows: FakeBW[] = [];

const makeFakeWebContents = (): FakeWC => {
  const listeners: Record<string, Array<(...a: any[]) => void>> = {};
  const register = (event: string, fn: (...a: any[]) => void) => {
    (listeners[event] ??= []).push(fn);
  };
  return {
    isLoading: jest.fn(() => false),
    send: jest.fn(),
    on: jest.fn((event: string, fn: any) => register(event, fn)),
    once: jest.fn((event: string, fn: any) => register(event, fn)),
    setWindowOpenHandler: jest.fn(),
    listeners,
  };
};

// Deferred `loadFile` so tests can control exactly when the page "finishes".
let loadFileDeferred: {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: Error) => void;
} | null = null;
const makeDeferred = () => {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

class FakeBrowserWindow {
  webContents = makeFakeWebContents();

  listeners: Record<string, Array<(...a: any[]) => void>> = {};

  private register(event: string, fn: (...a: any[]) => void) {
    (this.listeners[event] ??= []).push(fn);
  }

  on = jest.fn((event: string, fn: any) => this.register(event, fn));

  once = jest.fn((event: string, fn: any) => this.register(event, fn));

  loadFile = jest.fn(() => {
    if (loadFileDeferred) return loadFileDeferred.promise;
    return Promise.resolve();
  });

  setTitle = jest.fn();

  show = jest.fn();

  focus = jest.fn();

  isMinimized = jest.fn(() => false);

  restore = jest.fn();

  isDestroyed = jest.fn(() => false);

  destroy = jest.fn(() => {
    this.isDestroyed.mockReturnValue(true);
    (this.listeners.closed ?? []).forEach((fn) => fn());
  });

  getNormalBounds = jest.fn(() => ({ x: 0, y: 0, width: 1200, height: 800 }));

  constructor() {
    createdWindows.push(this as unknown as FakeBW);
  }
}

jest.mock('electron', () => ({
  nativeTheme: { shouldUseDarkColors: true },
  shell: { openExternal: jest.fn() },
  app: { getAppPath: jest.fn(() => '/app'), on: jest.fn() },
  BrowserWindow: jest.fn().mockImplementation(() => new FakeBrowserWindow()),
  screen: {
    getDisplayNearestPoint: jest.fn(() => ({
      workAreaSize: { width: 1920, height: 1080 },
      workArea: { x: 0, y: 0, width: 1920, height: 1080 },
    })),
  },
}));

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
const flushPromises = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

const fire = (
  listeners: Record<string, Array<(...a: any[]) => void>>,
  event: string,
  ...args: any[]
) => {
  (listeners[event] ?? []).forEach((fn) => fn(...args));
};

const baseRequest = {
  server: 'https://server.example',
  documentUrl: 'https://server.example/file.pdf',
  documentFormat: 'pdf',
};

describe('documentViewerWindow/ipc — reused-window send race', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    handleRegistry.clear();
    createdWindows.length = 0;
    loadFileDeferred = null;
  });

  it('awaits loadFile before resolving the open (window not "built" until the page loaded)', async () => {
    const { openDocumentViewerWindow } = await import('../ipc');

    loadFileDeferred = makeDeferred();
    const openPromise = openDocumentViewerWindow(baseRequest);
    await flushPromises();

    // The open has not resolved yet: loadFile is still pending.
    let resolved = false;
    openPromise.then(() => {
      resolved = true;
    });
    await flushPromises();
    expect(resolved).toBe(false);

    loadFileDeferred.resolve();
    await openPromise;
    expect(resolved).toBe(true);
  });

  it('sends immediately to a reused window that has finished loading', async () => {
    const { openDocumentViewerWindow } = await import('../ipc');

    await openDocumentViewerWindow(baseRequest);
    const win = createdWindows[0];
    win.webContents.isLoading.mockReturnValue(false);

    await openDocumentViewerWindow({
      ...baseRequest,
      documentUrl: 'https://server.example/second.pdf',
    });

    expect(win.webContents.send).toHaveBeenCalledWith(
      'document-viewer-window/document-changed',
      expect.objectContaining({ url: 'https://server.example/second.pdf' })
    );
  });

  it('defers the send until did-finish-load when the reused window is still loading', async () => {
    const { openDocumentViewerWindow } = await import('../ipc');

    await openDocumentViewerWindow(baseRequest);
    const win = createdWindows[0];
    win.webContents.isLoading.mockReturnValue(true);

    await openDocumentViewerWindow({
      ...baseRequest,
      documentUrl: 'https://server.example/second.pdf',
    });

    // Not sent yet: the page is still loading.
    expect(win.webContents.send).not.toHaveBeenCalled();

    fire(win.webContents.listeners, 'did-finish-load');

    expect(win.webContents.send).toHaveBeenCalledWith(
      'document-viewer-window/document-changed',
      expect.objectContaining({ url: 'https://server.example/second.pdf' })
    );
  });

  it('rapid successive opens during a load end up showing only the LAST requested document', async () => {
    const { openDocumentViewerWindow } = await import('../ipc');

    await openDocumentViewerWindow(baseRequest);
    const win = createdWindows[0];
    win.webContents.isLoading.mockReturnValue(true);

    await openDocumentViewerWindow({
      ...baseRequest,
      documentUrl: 'https://server.example/second.pdf',
    });
    await openDocumentViewerWindow({
      ...baseRequest,
      documentUrl: 'https://server.example/third.pdf',
    });

    fire(win.webContents.listeners, 'did-finish-load');

    expect(win.webContents.send).toHaveBeenCalledTimes(1);
    expect(win.webContents.send).toHaveBeenCalledWith(
      'document-viewer-window/document-changed',
      expect.objectContaining({ url: 'https://server.example/third.pdf' })
    );
  });

  it('restores a minimized reused window before focusing it', async () => {
    const { openDocumentViewerWindow } = await import('../ipc');

    await openDocumentViewerWindow(baseRequest);
    const win = createdWindows[0] as unknown as {
      webContents: FakeWC;
      isMinimized: jest.Mock;
      restore: jest.Mock;
      show: jest.Mock;
      focus: jest.Mock;
    };
    win.webContents.isLoading.mockReturnValue(false);
    win.isMinimized.mockReturnValue(true);

    await openDocumentViewerWindow({
      ...baseRequest,
      documentUrl: 'https://server.example/second.pdf',
    });

    expect(win.restore).toHaveBeenCalled();
    expect(win.show).toHaveBeenCalled();
    expect(win.focus).toHaveBeenCalled();
  });

  it('does not send once the reused window has been destroyed before did-finish-load fires', async () => {
    const { openDocumentViewerWindow } = await import('../ipc');

    await openDocumentViewerWindow(baseRequest);
    const win = createdWindows[0];
    win.webContents.isLoading.mockReturnValue(true);

    await openDocumentViewerWindow({
      ...baseRequest,
      documentUrl: 'https://server.example/second.pdf',
    });

    win.isDestroyed.mockReturnValue(true);
    fire(win.webContents.listeners, 'did-finish-load');

    expect(win.webContents.send).not.toHaveBeenCalled();
  });

  it('shows the window when ready-to-show fires while loadFile is still pending', async () => {
    const { openDocumentViewerWindow } = await import('../ipc');

    loadFileDeferred = makeDeferred();
    const openPromise = openDocumentViewerWindow(baseRequest);
    await flushPromises();
    const win = createdWindows[0] as unknown as {
      listeners: Record<string, Array<(...a: any[]) => void>>;
      show: jest.Mock;
    };

    // The first paint can land before the page's load promise settles.
    fire(win.listeners, 'ready-to-show');
    expect(win.show).toHaveBeenCalled();

    loadFileDeferred.resolve();
    await openPromise;
  });

  it('keeps the close and navigation guards when loadFile rejects', async () => {
    const { openDocumentViewerWindow } = await import('../ipc');

    loadFileDeferred = makeDeferred();
    const openPromise = openDocumentViewerWindow(baseRequest);
    await flushPromises();
    const win = createdWindows[0];

    loadFileDeferred.reject(new Error('load failed'));
    await expect(openPromise).rejects.toThrow('load failed');

    expect(win.listeners.closed?.length).toBeGreaterThan(0);
    expect(win.webContents.listeners['will-navigate']?.length).toBeGreaterThan(
      0
    );
  });
});

describe('documentViewerWindow/ipc — isolation', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    handleRegistry.clear();
    createdWindows.length = 0;
    loadFileDeferred = null;
  });

  it('gives the page no Node access', async () => {
    const { BrowserWindow } = await import('electron');
    const { openDocumentViewerWindow } = await import('../ipc');
    await openDocumentViewerWindow(baseRequest);

    expect(
      (BrowserWindow as unknown as jest.Mock).mock.calls[0][0].webPreferences
    ).toMatchObject({
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    });
  });

  it('forces safe settings on an embedded view', async () => {
    const { openDocumentViewerWindow } = await import('../ipc');
    await openDocumentViewerWindow(baseRequest);

    const webPreferences = {
      preload: 'file:///other.js',
      nodeIntegration: true,
      nodeIntegrationInSubFrames: true,
      contextIsolation: false,
      sandbox: false,
      webSecurity: false,
    };
    fire(
      createdWindows[0].webContents.listeners,
      'did-navigate',
      {},
      `file:///app/page.html?${new URLSearchParams({
        url: baseRequest.documentUrl,
        format: 'pdf',
        partition: `persist:${baseRequest.server}`,
        server: baseRequest.server,
      })}`
    );
    fire(
      createdWindows[0].webContents.listeners,
      'will-attach-webview',
      { preventDefault: jest.fn() },
      webPreferences
    );

    expect(webPreferences).toEqual({
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
    });
  });

  describe('embedded views', () => {
    const markdown = { ...baseRequest, documentFormat: 'markdown' };
    const pageUrl = (request: typeof baseRequest) =>
      `file:///app/document-viewer-window.html?${new URLSearchParams({
        transparent: 'false',
        url: request.documentUrl,
        format: request.documentFormat,
        partition: `persist:${request.server}`,
        server: request.server,
      })}`;
    const navigate = (url: string) =>
      fire(createdWindows[0].webContents.listeners, 'did-navigate', {}, url);
    const canEmbed = () => {
      const event = { preventDefault: jest.fn() };
      fire(
        createdWindows[0].webContents.listeners,
        'will-attach-webview',
        event,
        {}
      );
      return event.preventDefault.mock.calls.length === 0;
    };

    it('allows one only on a page loaded for a PDF, in the same window', async () => {
      const { openDocumentViewerWindow } = await import('../ipc');

      await openDocumentViewerWindow(markdown);
      navigate(pageUrl(markdown));
      expect(canEmbed()).toBe(false);

      await openDocumentViewerWindow(baseRequest);
      expect(canEmbed()).toBe(false);
      navigate(pageUrl(baseRequest));
      expect(canEmbed()).toBe(true);

      await openDocumentViewerWindow(markdown);
      expect(canEmbed()).toBe(false);
      navigate(pageUrl(markdown));
      expect(canEmbed()).toBe(false);

      expect(createdWindows).toHaveLength(1);
      expect(createdWindows[0].loadFile).toHaveBeenCalledTimes(3);
    });

    it('refuses a markdown page that reloads under another address', async () => {
      const { openDocumentViewerWindow } = await import('../ipc');

      await openDocumentViewerWindow(markdown);
      navigate(pageUrl(baseRequest));
      expect(canEmbed()).toBe(false);

      await openDocumentViewerWindow(baseRequest);
      navigate(pageUrl(markdown));
      expect(canEmbed()).toBe(false);
    });

    it('does not let a page stay when the next one loads', async () => {
      const { openDocumentViewerWindow } = await import('../ipc');
      await openDocumentViewerWindow(markdown);
      const event = { preventDefault: jest.fn() };

      fire(
        createdWindows[0].webContents.listeners,
        'will-prevent-unload',
        event
      );

      expect(event.preventDefault).toHaveBeenCalled();
    });
  });

  it('saves only the document that is open', async () => {
    const { saveDocument } = await import('../saveDocument');
    const { openDocumentViewerWindow, startDocumentViewerWindowHandler } =
      await import('../ipc');
    startDocumentViewerWindowHandler();
    await openDocumentViewerWindow(baseRequest);
    const save = handleRegistry.get('document-viewer-window/save-document')!;

    await expect(
      save({}, 'https://server.example/previous.pdf', baseRequest.server)
    ).resolves.toEqual({ success: false });
    expect(saveDocument).not.toHaveBeenCalled();

    await save({}, baseRequest.documentUrl, baseRequest.server);
    expect(saveDocument).toHaveBeenCalledWith(
      createdWindows[0],
      expect.objectContaining({ url: baseRequest.documentUrl, format: 'pdf' })
    );
  });

  it('keeps one window when the kind of document changes during a build', async () => {
    const { openDocumentViewerWindow } = await import('../ipc');
    const markdown = { ...baseRequest, documentFormat: 'markdown' };

    await Promise.all([
      openDocumentViewerWindow(baseRequest),
      openDocumentViewerWindow(markdown),
      openDocumentViewerWindow(baseRequest),
    ]);

    expect(createdWindows.filter((win) => !win.isDestroyed())).toHaveLength(1);
  });

  it('knows which document is open', async () => {
    const { isOpenDocument, openDocumentViewerWindow } = await import('../ipc');
    const { server, documentUrl } = baseRequest;

    expect(isOpenDocument(documentUrl, server)).toBe(false);
    await openDocumentViewerWindow(baseRequest);
    expect(isOpenDocument(documentUrl, server)).toBe(true);
    expect(isOpenDocument('https://server.example/other', server)).toBe(false);
    expect(isOpenDocument(documentUrl, 'https://other.example')).toBe(false);
  });

  it('opens only web and mail links', async () => {
    const { shell } = await import('electron');
    const { startDocumentViewerWindowHandler } = await import('../ipc');
    startDocumentViewerWindowHandler();
    const openLink = handleRegistry.get('document-viewer-window/open-link')!;

    await openLink({}, 'https://example.com/page');
    await expect(openLink({}, 'file:///etc/hosts')).rejects.toThrow(
      'Link protocol not allowed'
    );

    expect((shell.openExternal as jest.Mock).mock.calls).toEqual([
      ['https://example.com/page'],
    ]);
  });
});
