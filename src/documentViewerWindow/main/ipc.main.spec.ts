/**
 * Tests for `src/documentViewerWindow/ipc.ts`: one window, and a new page
 * process for each document. This file lives in `main/` (mirroring the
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
// event listeners, plus a controllable `loadFile`.
// ---------------------------------------------------------------------------
type FakeWC = {
  isCrashed: jest.Mock;
  getOSProcessId: jest.Mock;
  forcefullyCrashRenderer: jest.Mock;
  on: jest.Mock;
  once: jest.Mock;
  removeListener: jest.Mock;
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
    isCrashed: jest.fn(() => false),
    // No process: the specs end the page with the Electron call on every system.
    getOSProcessId: jest.fn(() => 0),
    forcefullyCrashRenderer: jest.fn(() =>
      (listeners['render-process-gone'] ?? []).forEach((fn) => fn())
    ),
    on: jest.fn((event: string, fn: any) => register(event, fn)),
    once: jest.fn((event: string, fn: any) => register(event, fn)),
    removeListener: jest.fn((event: string, fn: any) => {
      listeners[event] = (listeners[event] ?? []).filter((l) => l !== fn);
    }),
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

describe('documentViewerWindow/ipc — one window for every document', () => {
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

  const pdf = (name: string) => ({
    ...baseRequest,
    documentUrl: `https://server.example/${name}.pdf`,
  });
  const loadedUrls = () =>
    createdWindows[0].loadFile.mock.calls.map(([, { query }]) => query.url);

  it('ends the page before it loads the next document in the same window', async () => {
    const { openDocumentViewerWindow } = await import('../ipc');
    await openDocumentViewerWindow(pdf('first'));
    const { loadFile, webContents } = createdWindows[0];
    expect(webContents.forcefullyCrashRenderer).not.toHaveBeenCalled();

    await openDocumentViewerWindow(pdf('second'));

    expect(createdWindows).toHaveLength(1);
    expect(loadedUrls()).toEqual([
      pdf('first').documentUrl,
      pdf('second').documentUrl,
    ]);
    expect(
      webContents.forcefullyCrashRenderer.mock.invocationCallOrder[0]
    ).toBeLessThan(loadFile.mock.invocationCallOrder[1]);
  });

  it('kills the page on Linux, where a forced crash can be reported', async () => {
    const { platform } = process;
    Object.defineProperty(process, 'platform', { value: 'linux' });
    const { openDocumentViewerWindow } = await import('../ipc');
    await openDocumentViewerWindow(pdf('first'));
    const { webContents } = createdWindows[0];
    webContents.getOSProcessId.mockReturnValue(4321);
    const kill = jest.spyOn(process, 'kill').mockImplementation(() => {
      fire(webContents.listeners, 'render-process-gone');
      return true;
    });

    try {
      await openDocumentViewerWindow(pdf('second'));

      expect(kill).toHaveBeenCalledWith(4321, 'SIGKILL');
      expect(webContents.forcefullyCrashRenderer).not.toHaveBeenCalled();
      expect(loadedUrls()).toHaveLength(2);
    } finally {
      kill.mockRestore();
      Object.defineProperty(process, 'platform', { value: platform });
    }
  });

  it('opens a document after the page has crashed', async () => {
    const { openDocumentViewerWindow } = await import('../ipc');
    await openDocumentViewerWindow(pdf('first'));
    createdWindows[0].webContents.isCrashed.mockReturnValue(true);

    await openDocumentViewerWindow(pdf('second'));

    expect(loadedUrls()).toHaveLength(2);
  });

  it('stops when the window closes while its page ends', async () => {
    const { openDocumentViewerWindow } = await import('../ipc');
    await openDocumentViewerWindow(pdf('first'));
    const win = createdWindows[0];
    win.webContents.forcefullyCrashRenderer.mockImplementation(() => {
      win.isDestroyed.mockReturnValue(true);
      fire(win.webContents.listeners, 'destroyed');
    });

    await openDocumentViewerWindow(pdf('second'));

    expect(loadedUrls()).toHaveLength(1);
  });

  it('skips to the last of several documents opened during a load', async () => {
    const { openDocumentViewerWindow } = await import('../ipc');

    await Promise.all(
      ['first', 'second', 'third'].map((name) =>
        openDocumentViewerWindow(pdf(name))
      )
    );

    expect(createdWindows).toHaveLength(1);
    expect(loadedUrls()).toEqual([
      pdf('first').documentUrl,
      pdf('third').documentUrl,
    ]);
  });

  it('opens the next document after a load that failed', async () => {
    const { openDocumentViewerWindow } = await import('../ipc');
    loadFileDeferred = makeDeferred();
    const failed = openDocumentViewerWindow(pdf('first'));
    await flushPromises();
    const next = openDocumentViewerWindow(pdf('second'));

    loadFileDeferred.reject(new Error('load failed'));
    loadFileDeferred = null;

    await expect(failed).rejects.toThrow('load failed');
    await next;
    expect(loadedUrls()).toHaveLength(2);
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
    win.isMinimized.mockReturnValue(true);

    await openDocumentViewerWindow({
      ...baseRequest,
      documentUrl: 'https://server.example/second.pdf',
    });

    expect(win.restore).toHaveBeenCalled();
    expect(win.show).toHaveBeenCalled();
    expect(win.focus).toHaveBeenCalled();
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
      'will-attach-webview',
      { preventDefault: jest.fn() },
      webPreferences,
      {
        src: baseRequest.documentUrl,
        partition: `persist:${baseRequest.server}`,
      }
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
    // The view attaches as a blank page, and loads the PDF after that.
    const view = {
      src: 'about:blank',
      partition: `persist:${baseRequest.server}`,
    };
    const canEmbed = (params: typeof view) => {
      const event = { preventDefault: jest.fn() };
      fire(
        createdWindows[0].webContents.listeners,
        'will-attach-webview',
        event,
        {},
        params
      );
      return event.preventDefault.mock.calls.length === 0;
    };

    it('allows one only while a PDF is loaded', async () => {
      const { openDocumentViewerWindow } = await import('../ipc');
      const markdown = { ...baseRequest, documentFormat: 'markdown' };

      await openDocumentViewerWindow(markdown);
      expect(canEmbed(view)).toBe(false);

      await openDocumentViewerWindow(baseRequest);
      expect(canEmbed(view)).toBe(true);

      await openDocumentViewerWindow(markdown);
      expect(canEmbed(view)).toBe(false);
    });

    it('allows one only on the session of the workspace', async () => {
      const { openDocumentViewerWindow } = await import('../ipc');
      await openDocumentViewerWindow(baseRequest);

      expect(canEmbed({ ...view, partition: 'persist:other' })).toBe(false);
    });

    it('gives nothing to a page that is about to end', async () => {
      const { isOpenDocument, openDocumentViewerWindow } = await import(
        '../ipc'
      );
      await openDocumentViewerWindow({
        ...baseRequest,
        documentFormat: 'markdown',
      });
      let allowed = true;
      const { webContents } = createdWindows[0];
      webContents.forcefullyCrashRenderer.mockImplementation(() => {
        allowed =
          canEmbed(view) ||
          isOpenDocument(baseRequest.documentUrl, baseRequest.server);
        fire(webContents.listeners, 'render-process-gone');
      });

      await openDocumentViewerWindow(baseRequest);

      expect(allowed).toBe(false);
    });
  });

  it('does not let the page keep its window open', async () => {
    const { openDocumentViewerWindow } = await import('../ipc');
    await openDocumentViewerWindow(baseRequest);
    const event = { preventDefault: jest.fn() };

    fire(createdWindows[0].webContents.listeners, 'will-prevent-unload', event);

    expect(event.preventDefault).toHaveBeenCalled();
  });

  it('refuses every navigation that the page starts, a reload included', async () => {
    const { openDocumentViewerWindow } = await import('../ipc');
    await openDocumentViewerWindow(baseRequest);
    const event = { preventDefault: jest.fn() };

    fire(createdWindows[0].webContents.listeners, 'will-navigate', event);

    expect(event.preventDefault).toHaveBeenCalled();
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
