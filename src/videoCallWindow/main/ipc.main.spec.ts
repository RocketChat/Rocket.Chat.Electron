/**
 * Regression tests for the PR #3359 hardening of `src/videoCallWindow/ipc.ts`.
 *
 * Location note: the brief asked for `src/videoCallWindow/ipc.main.spec.ts`, but
 * jest.config.js routes MAIN-process tests via
 *   '<rootDir>/src/*\/main/**\/*.(spec|test)...'  and
 *   '<rootDir>/src/**\/main.(spec|test)...'
 * The second pattern requires the literal filename `main.spec.ts`; a flat
 * `videoCallWindow/ipc.main.spec.ts` matches NEITHER project and is silently
 * never run (verified with `jest --listTests`). The established convention for
 * this module is the sibling `src/videoCallWindow/main/ipc.spec.ts`, which
 * matches `src/*\/main/**`. This file lives in that same `main/` dir so it is
 * actually discovered and run by the main-process project.
 *
 * Strategy A (chosen): exercise the real module wiring. We mock `'../../ipc/main'`
 * so every `handle(channel, cb)` registration captures `cb` into a map; the
 * open-window behavior is then driven by invoking the captured
 * `'video-call-window/open-window'` callback directly. All sibling imports of
 * `ipc.ts` (electron, serverView, serverViewScreenSharing, rootWindow, store,
 * etc.) are mocked. This validates the genuine flow:
 *   open-window callback -> openWindowQueue chain -> openVideoCallWindow ->
 *   activeCall assignment -> BrowserWindow creation -> 'closed'/'render-process-gone'
 *   listeners -> restoreServerViewHandler.
 *
 * `restoreServerViewHandler`, `activeCall` and `openVideoCallWindow` are
 * module-internal and NOT exported. We observe them indirectly:
 *  - `activeCall.partition` / `isSharedSession` -> via the `loadFile` query
 *    `partition` arg AND via whether `restoreServerViewHandler` (fired through
 *    the BrowserWindow `'closed'` listener) calls `setupServerViewDisplayMedia`.
 *  - `restoreServerViewHandler` -> by capturing the BrowserWindow `'closed'`
 *    listener and the webContents `'render-process-gone'` listener and firing
 *    them, then asserting `setupServerViewDisplayMedia` calls.
 *  - serialization -> by gating the awaited `getRootWindow()` on a controllable
 *    deferred and asserting the 2nd BrowserWindow is not constructed until the
 *    1st open body resolves.
 *  - null-out guard -> by driving two opens then firing the FIRST window's
 *    delayed `'closed'` teardown and asserting the fresh `activeCall` survives
 *    (observed via a subsequent restore still targeting the 2nd server).
 *
 * No production code was changed; Strategy B (test-only export) was not needed.
 */
import type { WebContents } from 'electron';

// ---------------------------------------------------------------------------
// `handle` capture: the SUT calls handle() both at module top-level and inside
// startVideoCallWindowHandler(). We record every registration into a map keyed
// by channel so tests can invoke the open-window callback directly.
// ---------------------------------------------------------------------------
const handleRegistry = new Map<string, (...args: any[]) => any>();

jest.mock('../../ipc/main', () => ({
  handle: jest.fn((channel: string, cb: (...args: any[]) => any) => {
    handleRegistry.set(channel, cb);
    return () => handleRegistry.delete(channel);
  }),
}));

// --- serverView: controls server-URL resolution and live server webContents ---
const getServerUrlByWebContentsId = jest.fn();
const getWebContentsByServerUrl = jest.fn();
const setupServerViewPermissionHandler = jest.fn((..._a: any[]) => undefined);
const setVideoCallGuestMatcher = jest.fn((..._a: any[]) => undefined);
jest.mock('../../ui/main/serverView', () => ({
  getServerUrlByWebContentsId: (...a: any[]) =>
    getServerUrlByWebContentsId(...a),
  getWebContentsByServerUrl: (...a: any[]) => getWebContentsByServerUrl(...a),
  setupServerViewPermissionHandler: (...a: any[]) =>
    setupServerViewPermissionHandler(...a),
  setVideoCallGuestMatcher: (...a: any[]) => setVideoCallGuestMatcher(...a),
}));

// --- the handler restore + routing surface under test ---
const setupServerViewDisplayMedia = jest.fn((..._a: any[]) => undefined);
const handleServerViewDisplayMediaRequest = jest.fn(
  (..._a: any[]) => undefined
);
jest.mock('../../screenSharing/serverViewScreenSharing', () => ({
  setupServerViewDisplayMedia: (...a: any[]) =>
    setupServerViewDisplayMedia(...a),
  handleServerViewDisplayMediaRequest: (...a: any[]) =>
    handleServerViewDisplayMediaRequest(...a),
}));

// --- getRootWindow is the first awaited point inside openVideoCallWindow ---
// A controllable deferred lets us assert serialization ordering deterministically.
let rootWindowDeferred: {
  promise: Promise<any>;
  resolve: (v: any) => void;
} | null = null;
const makeDeferred = () => {
  let resolve!: (v: any) => void;
  const promise = new Promise<any>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};
const fakeRootWindow = {
  getNormalBounds: jest.fn(() => ({ x: 0, y: 0, width: 1200, height: 800 })),
  isDestroyed: jest.fn(() => false),
  isMinimized: jest.fn(() => false),
  restore: jest.fn(),
  show: jest.fn(),
  focus: jest.fn(),
};
const getRootWindow = jest.fn((..._a: any[]) => {
  // Default: resolve immediately. Tests can swap in a deferred to gate it.
  if (rootWindowDeferred) return rootWindowDeferred.promise;
  return Promise.resolve(fakeRootWindow);
});
const isInsideSomeScreen = jest.fn((..._a: any[]) => true);
jest.mock('../../ui/main/rootWindow', () => ({
  getRootWindow: (...a: any[]) => getRootWindow(...a),
  isInsideSomeScreen: (...a: any[]) => isInsideSomeScreen(...a),
}));

// --- store: select() returns a state shape sufficient for the open path ---
const select = jest.fn((..._a: any[]) => ({
  videoCallWindowState: { bounds: { x: 0, y: 0, width: 0, height: 0 } },
  isVideoCallWindowPersistenceEnabled: false,
  isAutoOpenEnabled: false,
}));
const dispatchLocal = jest.fn((..._a: any[]) => undefined);
const dispatch = jest.fn((..._a: any[]) => undefined);
jest.mock('../../store', () => ({
  select: (...a: any[]) => select(...a),
  dispatchLocal: (...a: any[]) => dispatchLocal(...a),
  dispatch: (...a: any[]) => dispatch(...a),
}));

// --- remaining leaf imports of ipc.ts: keep them inert ---
jest.mock('../../app/main/app', () => ({
  packageJsonInformation: { productName: 'Rocket.Chat' },
}));
jest.mock('../../i18n/common', () => ({ fallbackLng: 'en' }));
jest.mock('../../navigation/main', () => ({
  isProtocolAllowed: jest.fn(() => Promise.resolve(true)),
}));
jest.mock('../../screenSharing/desktopCapturerCache', () => ({
  clearDesktopCapturerCache: jest.fn(),
  getDesktopCapturerCacheStatus: jest.fn(() => ({
    cached: false,
    pending: false,
  })),
  prewarmDesktopCapturerCacheIfPermitted: jest.fn(),
}));
jest.mock('../../screenSharing/screenRecordingPermission', () => ({
  checkScreenRecordingPermission: jest.fn(() => Promise.resolve(true)),
}));
jest.mock('../../ui/main/debounce', () => ({
  debounce: (cb: any) => cb,
}));
jest.mock('../../ui/main/mediaPermissions', () => ({
  handleMediaPermissionRequest: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../utils/browserLauncher', () => ({
  openExternal: jest.fn(),
}));
// The screen picker module is dynamically imported by setupWebviewHandlers; a
// lightweight stub keeps that async branch from throwing.
jest.mock('../../screenSharing/screenPicker', () => ({
  createScreenPicker: jest.fn(() => ({
    handleDisplayMediaRequest: jest.fn(),
  })),
  InternalPickerProvider: class {},
}));
// ScreenSharingRequestTracker only needs to be constructible + .cleanup()/.cancelAll().
jest.mock('../../screenSharing/ScreenSharingRequestTracker', () => ({
  ScreenSharingRequestTracker: class {
    cleanup = jest.fn();

    cancelAll = jest.fn();

    createRequest = jest.fn();
  },
}));

// ---------------------------------------------------------------------------
// electron mock. BrowserWindow records constructions and exposes captured
// event listeners so tests can fire 'closed' / 'render-process-gone'.
// ---------------------------------------------------------------------------
type FakeWC = {
  id: number;
  isDestroyed: jest.Mock;
  on: jest.Mock;
  once: jest.Mock;
  setWindowOpenHandler: jest.Mock;
  removeAllListeners: jest.Mock;
  send: jest.Mock;
  session: { setPermissionRequestHandler: jest.Mock };
  executeJavaScript: jest.Mock;
  listeners: Record<string, Array<(...a: any[]) => void>>;
};

type FakeBW = {
  close: jest.Mock;
  webContents: FakeWC;
  loadFile: jest.Mock;
  listeners: Record<string, Array<(...a: any[]) => void>>;
  loadFileQuery: any;
};

const createdWindows: FakeBW[] = [];
let wcIdSeq = 1000;

const makeFakeWebContents = (): FakeWC => {
  const listeners: Record<string, Array<(...a: any[]) => void>> = {};
  const register = (event: string, fn: (...a: any[]) => void) => {
    (listeners[event] ??= []).push(fn);
  };
  return {
    id: wcIdSeq++,
    isDestroyed: jest.fn(() => false),
    on: jest.fn((event: string, fn: any) => register(event, fn)),
    once: jest.fn((event: string, fn: any) => register(event, fn)),
    setWindowOpenHandler: jest.fn(),
    removeAllListeners: jest.fn(),
    send: jest.fn(),
    session: { setPermissionRequestHandler: jest.fn() },
    executeJavaScript: jest.fn(() => Promise.resolve()),
    listeners,
  };
};

class FakeBrowserWindow {
  webContents = makeFakeWebContents();

  loadFile = jest.fn((_path: string, opts?: any) => {
    (this as unknown as FakeBW).loadFileQuery = opts?.query;
    return Promise.resolve();
  });

  listeners: Record<string, Array<(...a: any[]) => void>> = {};

  loadFileQuery: any = undefined;

  private register(event: string, fn: (...a: any[]) => void) {
    (this.listeners[event] ??= []).push(fn);
  }

  on = jest.fn((event: string, fn: any) => this.register(event, fn));

  once = jest.fn((event: string, fn: any) => this.register(event, fn));

  addListener = jest.fn((event: string, fn: any) => this.register(event, fn));

  removeAllListeners = jest.fn();

  close = jest.fn();

  isDestroyed = jest.fn(() => false);

  setTitle = jest.fn();

  show = jest.fn();

  focus = jest.fn();

  isMinimized = jest.fn(() => false);

  restore = jest.fn();

  isFocused = jest.fn(() => true);

  isVisible = jest.fn(() => true);

  getNormalBounds = jest.fn(() => ({ x: 0, y: 0, width: 1200, height: 800 }));

  constructor() {
    createdWindows.push(this as unknown as FakeBW);
  }
}

const screen = {
  getDisplayNearestPoint: jest.fn(() => ({
    workAreaSize: { width: 1920, height: 1080 },
    workArea: { x: 0, y: 0, width: 1920, height: 1080 },
  })),
};

jest.mock('electron', () => ({
  app: { getAppPath: jest.fn(() => '/app'), on: jest.fn() },
  autoUpdater: { on: jest.fn() },
  BrowserWindow: Object.assign(
    jest.fn().mockImplementation(() => new FakeBrowserWindow()),
    { fromWebContents: jest.fn(() => null) }
  ),
  ipcMain: {
    on: jest.fn(),
    once: jest.fn(),
    handle: jest.fn(),
    removeHandler: jest.fn(),
    removeListener: jest.fn(),
  },
  screen,
  webContents: {
    getAllWebContents: jest.fn(() => []),
    fromFrame: jest.fn(() => null),
  },
}));

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
const flushPromises = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

const makeCallerWc = (id: number): WebContents =>
  ({
    id,
    getURL: jest.fn(() => 'https://server.example/'),
    isDestroyed: jest.fn(() => false),
  }) as unknown as WebContents;

// Load the SUT fresh (resets module-internal `activeCall`, `openWindowQueue`,
// `videoCallWindow`) and register all handlers.
const loadModule = async () => {
  const mod = await import('../ipc');
  mod.startVideoCallWindowHandler();
  const openWindow = handleRegistry.get('video-call-window/open-window');
  if (!openWindow) throw new Error('open-window handler not registered');
  return { mod, openWindow };
};

// Drive a single open and wait for the queued chain + async body to settle.
const open = async (
  openWindow: (...a: any[]) => any,
  callerWc: WebContents,
  url = 'https://meet.example/room',
  options?: unknown
) => {
  const p = openWindow(callerWc, url, options);
  await flushPromises();
  await flushPromises();
  await p;
  await flushPromises();
};

// Fire a captured event listener set (window or webContents).
const fire = (
  listeners: Record<string, Array<(...a: any[]) => void>>,
  event: string,
  ...args: any[]
) => {
  (listeners[event] ?? []).forEach((fn) => fn(...args));
};

describe('videoCallWindow/ipc — PR #3359 hardening', () => {
  let realSetTimeout: typeof setTimeout;
  // Several tests below deliberately drive unresolvable-origin-server and
  // rejected-path branches that emit a diagnostic `console.warn` (fallback
  // partitioning, `open-in-main-window` path validation). Mute it here so the
  // expected, exercised warnings don't spam CI output; tests that want to
  // assert on it can still spy/restore console.warn themselves.
  let consoleWarnSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    handleRegistry.clear();
    createdWindows.length = 0;
    rootWindowDeferred = null;
    wcIdSeq = 1000;
    realSetTimeout = global.setTimeout;
    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation();
    // Re-apply default impls after clearAllMocks wiped them.
    select.mockImplementation(() => ({
      videoCallWindowState: { bounds: { x: 0, y: 0, width: 0, height: 0 } },
      isVideoCallWindowPersistenceEnabled: false,
      isAutoOpenEnabled: false,
    }));
    getRootWindow.mockImplementation(() =>
      rootWindowDeferred
        ? rootWindowDeferred.promise
        : Promise.resolve(fakeRootWindow)
    );
    // clearAllMocks() keeps mockReturnValue impls, so reset the root-window
    // window-state methods to deterministic defaults for each test.
    fakeRootWindow.isDestroyed.mockReturnValue(false);
    fakeRootWindow.isMinimized.mockReturnValue(false);
  });

  afterEach(() => {
    consoleWarnSpy.mockRestore();
  });

  // -------------------------------------------------------------------------
  // open — shared vs fallback partition  (behavior #1)
  // -------------------------------------------------------------------------
  it('open (shared): resolvable server -> partition persist:<url>, isSharedSession true', async () => {
    getServerUrlByWebContentsId.mockReturnValue('https://chat.example');
    const { openWindow } = await loadModule();

    await open(openWindow, makeCallerWc(42));

    expect(createdWindows).toHaveLength(1);
    // partition propagated to the loadFile handshake query
    expect(createdWindows[0].loadFileQuery.partition).toBe(
      'persist:https://chat.example'
    );

    // isSharedSession=true is proven by restore firing setupServerViewDisplayMedia:
    const serverWc = { isDestroyed: jest.fn(() => false) };
    getWebContentsByServerUrl.mockReturnValue(serverWc);
    fire(createdWindows[0].listeners, 'closed');
    expect(setupServerViewDisplayMedia).toHaveBeenCalledTimes(1);
    expect(setupServerViewDisplayMedia).toHaveBeenCalledWith(serverWc);
    // restore resolved the server URL stripped of the persist: prefix
    expect(getWebContentsByServerUrl).toHaveBeenCalledWith(
      'https://chat.example'
    );

    // restore also re-installs the permission handler (after awaiting the
    // root window) so the live main webview's prompts come back.
    await flushPromises();
    expect(setupServerViewPermissionHandler).toHaveBeenCalledTimes(1);
    expect(setupServerViewPermissionHandler).toHaveBeenCalledWith(
      serverWc,
      fakeRootWindow
    );
  });

  it('media matcher: true only for a webview hosted by the open call window', async () => {
    getServerUrlByWebContentsId.mockReturnValue('https://chat.example');
    const { openWindow } = await loadModule();

    await open(openWindow, makeCallerWc(42));

    const { calls } = setVideoCallGuestMatcher.mock;
    const matcher = calls[calls.length - 1][0] as (wc: unknown) => boolean;
    expect(matcher({ hostWebContents: createdWindows[0].webContents })).toBe(
      true
    );
    expect(matcher({ hostWebContents: { id: 99 } })).toBe(false);
    expect(matcher({ hostWebContents: null })).toBe(false);
    expect(matcher(undefined)).toBe(false);
  });

  it('open (fallback): unresolvable server -> partition persist:jitsi-session, isSharedSession false', async () => {
    getServerUrlByWebContentsId.mockReturnValue(undefined);
    const { openWindow } = await loadModule();

    await open(openWindow, makeCallerWc(7));

    expect(createdWindows).toHaveLength(1);
    expect(createdWindows[0].loadFileQuery.partition).toBe(
      'persist:jitsi-session'
    );

    // isSharedSession=false -> restore is a no-op
    fire(createdWindows[0].listeners, 'closed');
    await flushPromises();
    expect(setupServerViewDisplayMedia).not.toHaveBeenCalled();
    expect(setupServerViewPermissionHandler).not.toHaveBeenCalled();
  });

  // -------------------------------------------------------------------------
  // restore — shared / fallback / destroyed / idempotent  (behavior #3)
  // Driven through the BrowserWindow 'closed' listener (the real call site of
  // restoreServerViewHandler with the captured call).
  // -------------------------------------------------------------------------
  it('restore (shared): live, non-destroyed server webContents -> setupServerViewDisplayMedia called once', async () => {
    getServerUrlByWebContentsId.mockReturnValue('https://a.example');
    const { openWindow } = await loadModule();
    await open(openWindow, makeCallerWc(1));

    const serverWc = { isDestroyed: jest.fn(() => false) };
    getWebContentsByServerUrl.mockReturnValue(serverWc);

    fire(createdWindows[0].listeners, 'closed');

    expect(setupServerViewDisplayMedia).toHaveBeenCalledTimes(1);
    expect(setupServerViewDisplayMedia).toHaveBeenCalledWith(serverWc);
  });

  it('restore (fallback): isSharedSession=false -> setupServerViewDisplayMedia NOT called', async () => {
    getServerUrlByWebContentsId.mockReturnValue(undefined);
    const { openWindow } = await loadModule();
    await open(openWindow, makeCallerWc(1));

    getWebContentsByServerUrl.mockReturnValue({
      isDestroyed: jest.fn(() => false),
    });
    fire(createdWindows[0].listeners, 'closed');

    expect(getWebContentsByServerUrl).not.toHaveBeenCalled();
    expect(setupServerViewDisplayMedia).not.toHaveBeenCalled();
  });

  it('restore (unresolved server): getWebContentsByServerUrl returns undefined -> NOT called', async () => {
    getServerUrlByWebContentsId.mockReturnValue('https://gone.example');
    const { openWindow } = await loadModule();
    await open(openWindow, makeCallerWc(1));

    getWebContentsByServerUrl.mockReturnValue(undefined);
    fire(createdWindows[0].listeners, 'closed');

    expect(getWebContentsByServerUrl).toHaveBeenCalledWith(
      'https://gone.example'
    );
    expect(setupServerViewDisplayMedia).not.toHaveBeenCalled();
  });

  it('restore (destroyed server): isDestroyed()===true -> NOT called', async () => {
    getServerUrlByWebContentsId.mockReturnValue('https://dead.example');
    const { openWindow } = await loadModule();
    await open(openWindow, makeCallerWc(1));

    getWebContentsByServerUrl.mockReturnValue({
      isDestroyed: jest.fn(() => true),
    });
    fire(createdWindows[0].listeners, 'closed');

    expect(setupServerViewDisplayMedia).not.toHaveBeenCalled();
  });

  it('restore (idempotent): firing restore via closed + render-process-gone 3x -> called 3x, no throw', async () => {
    getServerUrlByWebContentsId.mockReturnValue('https://idem.example');
    const { openWindow } = await loadModule();
    await open(openWindow, makeCallerWc(1));

    const serverWc = { isDestroyed: jest.fn(() => false) };
    getWebContentsByServerUrl.mockReturnValue(serverWc);

    // three independent restore invocations across the real call sites:
    expect(() => {
      fire(createdWindows[0].listeners, 'closed'); // window 'closed'
      fire(createdWindows[0].webContents.listeners, 'render-process-gone'); // crash path
      fire(createdWindows[0].listeners, 'closed'); // again
    }).not.toThrow();

    expect(setupServerViewDisplayMedia).toHaveBeenCalledTimes(3);
    expect(setupServerViewDisplayMedia).toHaveBeenCalledWith(serverWc);

    // The permission-handler restore is awaited; flush, then it must mirror the
    // display-media restore (once per invocation).
    await flushPromises();
    expect(setupServerViewPermissionHandler).toHaveBeenCalledTimes(3);
    expect(setupServerViewPermissionHandler).toHaveBeenCalledWith(
      serverWc,
      fakeRootWindow
    );
  });

  // -------------------------------------------------------------------------
  // render-process-gone restore path  (behavior #3, crash entry)
  // -------------------------------------------------------------------------
  it('restore via render-process-gone: shared session restores handler', async () => {
    getServerUrlByWebContentsId.mockReturnValue('https://crash.example');
    const { openWindow } = await loadModule();
    await open(openWindow, makeCallerWc(1));

    const serverWc = { isDestroyed: jest.fn(() => false) };
    getWebContentsByServerUrl.mockReturnValue(serverWc);

    fire(createdWindows[0].webContents.listeners, 'render-process-gone');

    expect(setupServerViewDisplayMedia).toHaveBeenCalledTimes(1);
    expect(setupServerViewDisplayMedia).toHaveBeenCalledWith(serverWc);
  });

  // -------------------------------------------------------------------------
  // null-out guard  (behavior #5)
  // A stale prior-window 'closed' teardown firing AFTER a fresh open must not
  // wipe the freshly-set activeCall. We prove the fresh activeCall survives by
  // showing a restore for the SECOND server still works after the first
  // window's delayed teardown ran.
  // -------------------------------------------------------------------------
  it('null-out guard: stale first-window teardown does not wipe fresh activeCall', async () => {
    // First open -> server A
    getServerUrlByWebContentsId.mockReturnValue('https://first.example');
    const { openWindow } = await loadModule();
    await open(openWindow, makeCallerWc(1), 'https://meet.example/a');
    const firstWindow = createdWindows[0];

    // Second open -> server B (fresh activeCall = B). A DIFFERENT conference URL
    // so the same-conference focus short-circuit is not taken; the existing-
    // window guard in openVideoCallWindow closes the first window synchronously.
    getServerUrlByWebContentsId.mockReturnValue('https://second.example');
    await open(openWindow, makeCallerWc(2), 'https://meet.example/b');
    expect(createdWindows).toHaveLength(2);
    const secondWindow = createdWindows[1];

    // Now fire the FIRST window's 'closed' teardown. Its captured call (A) !==
    // current activeCall (B), so the `if (activeCall === capturedCall)` guard
    // must NOT null activeCall. We let its 50ms setTimeout run.
    fire(firstWindow.listeners, 'closed');
    await new Promise((r) => realSetTimeout(r, 80));

    // activeCall must still be B: firing the SECOND window's restore resolves
    // server B (not A, not undefined).
    const serverBWc = { isDestroyed: jest.fn(() => false) };
    getWebContentsByServerUrl.mockReturnValue(serverBWc);
    fire(secondWindow.listeners, 'closed');

    expect(getWebContentsByServerUrl).toHaveBeenLastCalledWith(
      'https://second.example'
    );
    expect(setupServerViewDisplayMedia).toHaveBeenLastCalledWith(serverBWc);
  });

  // -------------------------------------------------------------------------
  // serialization / race  (behavior #6)
  // openWindowQueue chains opens; getRootWindow() is the first awaited point in
  // the body. Gating it on a deferred proves the 2nd open's BrowserWindow is
  // NOT constructed until the 1st open's body completes.
  // -------------------------------------------------------------------------
  it('serialization: two unawaited opens construct BrowserWindows serially, last open wins', async () => {
    getServerUrlByWebContentsId.mockReturnValue('https://serial.example');
    const { openWindow } = await loadModule();

    // Gate the FIRST open at getRootWindow.
    const d1 = makeDeferred();
    rootWindowDeferred = d1;

    const p1 = openWindow(makeCallerWc(1), 'https://meet.example/a', undefined);
    const p2 = openWindow(makeCallerWc(2), 'https://meet.example/b', undefined);
    await flushPromises();
    await flushPromises();

    // First open is blocked at getRootWindow; second open must not have run its
    // body yet because the queue serializes on p1. No window constructed.
    expect(createdWindows).toHaveLength(0);

    // Release the first open. From here the queue lets the second proceed; swap
    // back to immediate resolution so the second open's getRootWindow resolves.
    rootWindowDeferred = null;
    d1.resolve(fakeRootWindow);
    await flushPromises();
    await flushPromises();
    await p1;
    await flushPromises();
    await flushPromises();
    await p2;
    await flushPromises();

    // Both completed; exactly two windows created (one per open), in order.
    expect(createdWindows).toHaveLength(2);
    // The LAST open wins: loadFile carried the second URL.
    expect(createdWindows[1].loadFileQuery.url).toBe('https://meet.example/b');
  });

  it('keeps an existing call when a queued room request loses its workspace', async () => {
    const caller = makeCallerWc(42);
    const workspace = 'https://server.example/';
    getServerUrlByWebContentsId.mockReturnValue(workspace);
    const { openWindow } = await loadModule();

    const deferred = makeDeferred();
    rootWindowDeferred = deferred;
    const first = openWindow(caller, 'https://meet.example/active');
    await flushPromises();
    const room = openWindow(caller, `${workspace}conference/room`, {
      providerName: 'pexip',
      requireWorkspaceSession: true,
    });

    getServerUrlByWebContentsId.mockReturnValue(undefined);
    rootWindowDeferred = null;
    deferred.resolve(fakeRootWindow);
    await first;
    await room;

    expect(createdWindows).toHaveLength(1);
    expect(createdWindows[0].close).not.toHaveBeenCalled();
  });

  it('opens a live room request in its original workspace partition', async () => {
    const workspace = 'https://server.example/';
    getServerUrlByWebContentsId.mockReturnValue(workspace);
    const { openWindow } = await loadModule();
    const url = `${workspace}conference/room`;

    await open(openWindow, makeCallerWc(42), url, {
      providerName: 'pexip',
      requireWorkspaceSession: true,
    });

    expect(createdWindows).toHaveLength(1);
    expect(createdWindows[0].loadFileQuery).toEqual(
      expect.objectContaining({ url, partition: `persist:${workspace}` })
    );
  });

  // -------------------------------------------------------------------------
  // cleanup restore path  (behavior #2 gate + behavior #3 restore)
  // cleanupVideoCallResources() -> cleanupVideoCallWindow() -> restore.
  // -------------------------------------------------------------------------
  it('cleanupVideoCallResources triggers restore for shared session', async () => {
    getServerUrlByWebContentsId.mockReturnValue('https://cleanup.example');
    const { mod, openWindow } = await loadModule();
    await open(openWindow, makeCallerWc(1));

    const serverWc = { isDestroyed: jest.fn(() => false) };
    getWebContentsByServerUrl.mockReturnValue(serverWc);

    mod.cleanupVideoCallResources();
    await flushPromises();

    expect(setupServerViewDisplayMedia).toHaveBeenCalledWith(serverWc);
  });

  // -------------------------------------------------------------------------
  // open-in-main-window: focus the main window + emit 'navigate-to-route'
  // -------------------------------------------------------------------------
  describe('open-in-main-window', () => {
    const loadHandler = async () => {
      await loadModule();
      const handler = handleRegistry.get(
        'video-call-window/open-in-main-window'
      );
      if (!handler)
        throw new Error('open-in-main-window handler not registered');
      return handler;
    };

    const makeServerWc = () => ({
      isDestroyed: jest.fn(() => false),
      send: jest.fn(),
    });

    it("caller's server resolves -> focuses main window and emits navigate-to-route", async () => {
      getServerUrlByWebContentsId.mockReturnValue('https://chat.example');
      const serverWc = makeServerWc();
      getWebContentsByServerUrl.mockReturnValue(serverWc);

      const handler = await loadHandler();
      await handler(makeCallerWc(42), '/channel/general');

      expect(getServerUrlByWebContentsId).toHaveBeenCalledWith(42);
      expect(getWebContentsByServerUrl).toHaveBeenCalledWith(
        'https://chat.example'
      );
      expect(fakeRootWindow.show).toHaveBeenCalledTimes(1);
      expect(fakeRootWindow.focus).toHaveBeenCalledTimes(1);
      expect(serverWc.send).toHaveBeenCalledWith(
        'navigate-to-route',
        '/channel/general'
      );
    });

    it('falls back to the active server when the caller is unresolved', async () => {
      getServerUrlByWebContentsId.mockReturnValue(undefined);
      select.mockImplementation((sel: any) =>
        sel({ currentView: { url: 'https://active.example' } })
      );
      const serverWc = makeServerWc();
      getWebContentsByServerUrl.mockReturnValue(serverWc);

      const handler = await loadHandler();
      await handler(makeCallerWc(99), '/admin/rooms');

      expect(getWebContentsByServerUrl).toHaveBeenCalledWith(
        'https://active.example'
      );
      expect(serverWc.send).toHaveBeenCalledWith(
        'navigate-to-route',
        '/admin/rooms'
      );
    });

    it("prefers the active call's origin server over the active view when the caller is unresolved", async () => {
      // Open a call from server A so `activeCall.serverWebContentsId` is set.
      getServerUrlByWebContentsId.mockReturnValue('https://origin.example');
      const { openWindow } = await loadModule();
      await open(openWindow, makeCallerWc(50));

      // The open-in-main-window caller (the standalone video window) does not
      // resolve to a server; the active view is a *different* server. The
      // handler must target the call's origin server, not the active view.
      const handler = handleRegistry.get(
        'video-call-window/open-in-main-window'
      );
      if (!handler)
        throw new Error('open-in-main-window handler not registered');

      getServerUrlByWebContentsId.mockImplementation((id: number) =>
        id === 50 ? 'https://origin.example' : undefined
      );
      select.mockImplementation((sel: any) =>
        sel({ currentView: { url: 'https://other.example' } })
      );
      const serverWc = makeServerWc();
      getWebContentsByServerUrl.mockReturnValue(serverWc);

      await handler(makeCallerWc(999), '/channel/general');

      expect(getWebContentsByServerUrl).toHaveBeenCalledWith(
        'https://origin.example'
      );
      expect(getWebContentsByServerUrl).not.toHaveBeenCalledWith(
        'https://other.example'
      );
      expect(serverWc.send).toHaveBeenCalledWith(
        'navigate-to-route',
        '/channel/general'
      );
    });

    it('restores the main window when minimized', async () => {
      getServerUrlByWebContentsId.mockReturnValue('https://chat.example');
      getWebContentsByServerUrl.mockReturnValue(makeServerWc());
      fakeRootWindow.isMinimized.mockReturnValue(true);

      const handler = await loadHandler();
      await handler(makeCallerWc(1), '/channel/general');

      expect(fakeRootWindow.restore).toHaveBeenCalledTimes(1);
    });

    it.each([
      '//evil.example',
      'https://evil.example',
      '/\\evil.example',
      'channel/general',
    ])(
      'rejects non-relative path %p -> no focus, no navigate',
      async (badPath) => {
        getServerUrlByWebContentsId.mockReturnValue('https://chat.example');
        const serverWc = makeServerWc();
        getWebContentsByServerUrl.mockReturnValue(serverWc);

        const handler = await loadHandler();
        await handler(makeCallerWc(1), badPath);

        expect(serverWc.send).not.toHaveBeenCalled();
        expect(fakeRootWindow.focus).not.toHaveBeenCalled();
      }
    );

    it('no-ops safely when the target server webview is missing', async () => {
      getServerUrlByWebContentsId.mockReturnValue('https://chat.example');
      getWebContentsByServerUrl.mockReturnValue(undefined);

      const handler = await loadHandler();
      await expect(
        handler(makeCallerWc(1), '/channel/general')
      ).resolves.toBeUndefined();

      expect(fakeRootWindow.focus).not.toHaveBeenCalled();
    });

    it('no-ops safely when the target server webview is destroyed', async () => {
      getServerUrlByWebContentsId.mockReturnValue('https://chat.example');
      getWebContentsByServerUrl.mockReturnValue({
        isDestroyed: jest.fn(() => true),
        send: jest.fn(),
      });

      const handler = await loadHandler();
      await handler(makeCallerWc(1), '/channel/general');

      expect(fakeRootWindow.focus).not.toHaveBeenCalled();
    });
  });

  // -------------------------------------------------------------------------
  // close: 'video-call-window/close' (ipcMain.on) closes the sender's window
  // -------------------------------------------------------------------------
  describe('close', () => {
    const getCloseHandler = async () => {
      await loadModule();
      const electron = (await import('electron')) as any;
      const call = electron.ipcMain.on.mock.calls.find(
        ([channel]: [string]) => channel === 'video-call-window/close'
      );
      if (!call) throw new Error('close listener not registered');
      const fromWebContents = electron.BrowserWindow
        .fromWebContents as jest.Mock;
      fromWebContents.mockReset();
      return {
        listener: call[1] as (event: { sender: any }) => void,
        fromWebContents,
      };
    };

    it('closes the window resolved from the sender', async () => {
      const { listener, fromWebContents } = await getCloseHandler();
      const win = { isDestroyed: jest.fn(() => false), close: jest.fn() };
      fromWebContents.mockReturnValue(win);

      listener({ sender: { hostWebContents: null } });

      expect(win.close).toHaveBeenCalledTimes(1);
    });

    it('falls back to the host window for a webview-guest sender', async () => {
      const { listener, fromWebContents } = await getCloseHandler();
      const hostWebContents = { id: 5 };
      const win = { isDestroyed: jest.fn(() => false), close: jest.fn() };
      // Guest sender resolves to null; the hostWebContents resolves to the window.
      fromWebContents.mockReturnValueOnce(null).mockReturnValueOnce(win);

      listener({ sender: { hostWebContents } });

      expect(fromWebContents).toHaveBeenNthCalledWith(2, hostWebContents);
      expect(win.close).toHaveBeenCalledTimes(1);
    });

    it('does not close an already-destroyed window', async () => {
      const { listener, fromWebContents } = await getCloseHandler();
      const win = { isDestroyed: jest.fn(() => true), close: jest.fn() };
      fromWebContents.mockReturnValue(win);

      listener({ sender: { hostWebContents: null } });

      expect(win.close).not.toHaveBeenCalled();
      expect(getRootWindow).not.toHaveBeenCalled();
    });

    // The page asks to close when the user leaves the call.
    it('brings the main window to the front after closing the call window', async () => {
      const { listener, fromWebContents } = await getCloseHandler();
      const win = { isDestroyed: jest.fn(() => false), close: jest.fn() };
      fromWebContents.mockReturnValue(win);
      fakeRootWindow.isMinimized.mockReturnValue(true);

      listener({ sender: { hostWebContents: null } });
      await flushPromises();

      expect(win.close).toHaveBeenCalledTimes(1);
      expect(fakeRootWindow.restore).toHaveBeenCalledTimes(1);
      expect(fakeRootWindow.show).toHaveBeenCalledTimes(1);
      expect(fakeRootWindow.focus).toHaveBeenCalledTimes(1);
    });

    it('no-ops safely when no window resolves', async () => {
      const { listener, fromWebContents } = await getCloseHandler();
      fromWebContents.mockReturnValue(null);

      expect(() =>
        listener({ sender: { hostWebContents: null } })
      ).not.toThrow();
    });
  });

  describe('closing the window', () => {
    const openCallWindow = async () => {
      const { openWindow } = await loadModule();
      await open(openWindow, makeCallerWc(42));
      const win = createdWindows[0] as FakeBW & { close: jest.Mock };
      const closeEvents: Array<{ preventDefault: jest.Mock }> = [];
      const userCloses = () => {
        const event = { preventDefault: jest.fn() };
        closeEvents.push(event);
        fire(win.listeners, 'close', event);
        return event;
      };
      // A real close() emits 'close' again, which must now go through.
      win.close.mockImplementation(() => {
        userCloses();
      });
      return { win, userCloses, closeEvents };
    };

    const attachWebview = async (win: FakeBW) => {
      const guest = {
        hostWebContents: win.webContents,
        isDestroyed: () => false,
        send: jest.fn(),
      };
      const electron = (await import('electron')) as any;
      (electron.webContents.getAllWebContents as jest.Mock).mockReturnValue([
        guest,
      ]);
      return guest;
    };

    const answer = async (
      sender: { send: jest.Mock },
      keepOpen: unknown,
      requestId = sender.send.mock.calls[sender.send.mock.calls.length - 1]?.[1]
    ) => {
      const electron = (await import('electron')) as any;
      const [, listener] = electron.ipcMain.on.mock.calls.find(
        ([channel]: [string]) =>
          channel === 'video-call-window/close-request-answered'
      );
      listener({ sender }, requestId, keepOpen);
      await flushPromises();
    };

    it('asks the page and closes when it does not keep the window open', async () => {
      const { win, userCloses, closeEvents } = await openCallWindow();
      const guest = await attachWebview(win);

      expect(userCloses().preventDefault).toHaveBeenCalledTimes(1);
      expect(guest.send).toHaveBeenCalledWith(
        'video-call-window/close-requested-by-user',
        expect.any(Number)
      );
      expect(win.close).not.toHaveBeenCalled();

      await answer(guest, false);

      expect(win.close).toHaveBeenCalledTimes(1);
      expect(closeEvents[1].preventDefault).not.toHaveBeenCalled();
    });

    it('stays open when the page keeps it open', async () => {
      const { win, userCloses } = await openCallWindow();
      const guest = await attachWebview(win);

      userCloses();
      await answer(guest, true);

      expect(win.close).not.toHaveBeenCalled();
    });

    it('asks again on a close more than 5 s after the page kept it open', async () => {
      const { win, userCloses } = await openCallWindow();
      const guest = await attachWebview(win);
      const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
      try {
        userCloses();
        await answer(guest, true);
        now.mockReturnValue(1_005_001);
        expect(userCloses().preventDefault).toHaveBeenCalledTimes(1);
        await answer(guest, false);
      } finally {
        now.mockRestore();
      }

      expect(guest.send).toHaveBeenCalledTimes(2);
      expect(win.close).toHaveBeenCalledTimes(1);
    });

    it('closes without asking on a second close within 5 s of the page keeping it open', async () => {
      const { win, userCloses } = await openCallWindow();
      const guest = await attachWebview(win);
      const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
      try {
        userCloses();
        await answer(guest, true);
        now.mockReturnValue(1_005_000);
        userCloses();
        await flushPromises();
      } finally {
        now.mockRestore();
      }

      expect(guest.send).toHaveBeenCalledTimes(1);
      expect(win.close).toHaveBeenCalledTimes(1);
    });

    it('does not ask when the Windows session ends', async () => {
      const { win, userCloses } = await openCallWindow();
      const guest = await attachWebview(win);

      fire(win.listeners, 'session-end', {});

      expect(userCloses().preventDefault).not.toHaveBeenCalled();
      expect(guest.send).not.toHaveBeenCalled();
    });

    it('asks once while the page has not answered', async () => {
      const { win, userCloses } = await openCallWindow();
      const guest = await attachWebview(win);

      userCloses();
      expect(userCloses().preventDefault).toHaveBeenCalledTimes(1);

      expect(guest.send).toHaveBeenCalledTimes(1);
    });

    it('only takes the answer of the page it asked', async () => {
      const { win, userCloses } = await openCallWindow();
      const guest = await attachWebview(win);

      userCloses();
      const requestId = guest.send.mock.calls[0][1];
      await answer({ send: jest.fn() }, false, requestId);
      expect(win.close).not.toHaveBeenCalled();

      await answer(guest, false, requestId);
      expect(win.close).toHaveBeenCalledTimes(1);
    });

    it('closes when the window has no webview', async () => {
      const { win, userCloses } = await openCallWindow();

      userCloses();
      await flushPromises();

      expect(win.close).toHaveBeenCalledTimes(1);
    });

    it('closes when the page cannot be asked', async () => {
      const { win, userCloses } = await openCallWindow();
      const guest = await attachWebview(win);
      guest.send.mockImplementation(() => {
        throw new Error('gone');
      });

      userCloses();
      await flushPromises();

      expect(win.close).toHaveBeenCalledTimes(1);
    });

    it('closes when the page does not answer in time', async () => {
      const { win, userCloses } = await openCallWindow();
      const guest = await attachWebview(win);
      jest.useFakeTimers();
      try {
        userCloses();
        await jest.advanceTimersByTimeAsync(1000);
      } finally {
        jest.useRealTimers();
      }
      expect(win.close).toHaveBeenCalledTimes(1);

      await answer(guest, true);
      expect(win.close).toHaveBeenCalledTimes(1);
    });

    it('does not ask when the page closes the window', async () => {
      const { win, closeEvents } = await openCallWindow();
      const guest = await attachWebview(win);
      const electron = (await import('electron')) as any;
      const [, listener] = electron.ipcMain.on.mock.calls.find(
        ([channel]: [string]) => channel === 'video-call-window/close'
      );
      electron.BrowserWindow.fromWebContents.mockReturnValue(win);

      listener({ sender: { hostWebContents: null } });

      expect(win.close).toHaveBeenCalledTimes(1);
      expect(closeEvents[0].preventDefault).not.toHaveBeenCalled();
      expect(guest.send).not.toHaveBeenCalled();
    });

    it.each([
      ['app', 'before-quit'],
      ['autoUpdater', 'before-quit-for-update'],
    ])('does not ask after %s %s', async (emitter, eventName) => {
      const { win, userCloses } = await openCallWindow();
      const guest = await attachWebview(win);
      const electron = (await import('electron')) as any;
      const [, onQuit] = electron[emitter].on.mock.calls.find(
        ([name]: [string]) => name === eventName
      );

      onQuit();

      expect(userCloses().preventDefault).not.toHaveBeenCalled();
      expect(guest.send).not.toHaveBeenCalled();
    });
  });

  // -------------------------------------------------------------------------
  // media-capture-changed: 'video-call-window/media-capture-changed' (ipcMain.on)
  // -------------------------------------------------------------------------
  describe('media-capture-changed', () => {
    const getMediaCaptureHandler = async () => {
      await loadModule();
      const electron = (await import('electron')) as any;
      const call = electron.ipcMain.on.mock.calls.find(
        ([channel]: [string]) =>
          channel === 'video-call-window/media-capture-changed'
      );
      if (!call)
        throw new Error('media-capture-changed listener not registered');
      return call[1] as (event: unknown, state: unknown) => void;
    };

    it('dispatches WEBVIEW_MEDIA_CAPTURE_CHANGED for the shared session server', async () => {
      getServerUrlByWebContentsId.mockReturnValue('https://chat.example');
      const { openWindow } = await loadModule();
      await open(openWindow, makeCallerWc(1));

      const electron = (await import('electron')) as any;
      const call = electron.ipcMain.on.mock.calls.find(
        ([channel]: [string]) =>
          channel === 'video-call-window/media-capture-changed'
      );
      const listener = call[1] as (event: unknown, state: unknown) => void;

      listener({}, { camera: true, microphone: false, screen: false });

      expect(dispatch).toHaveBeenCalledWith({
        type: 'webview/media-capture-changed',
        payload: {
          url: 'https://chat.example',
          source: 'videoCall',
          state: { camera: true, microphone: false, screen: false },
        },
      });
    });

    it('does nothing when there is no active shared-session call', async () => {
      const listener = await getMediaCaptureHandler();

      listener({}, { camera: true, microphone: false, screen: false });

      expect(dispatch).not.toHaveBeenCalled();
    });

    it('does nothing for a malformed payload', async () => {
      getServerUrlByWebContentsId.mockReturnValue('https://chat.example');
      const { openWindow } = await loadModule();
      await open(openWindow, makeCallerWc(1));
      const electron = (await import('electron')) as any;
      const call = electron.ipcMain.on.mock.calls.find(
        ([channel]: [string]) =>
          channel === 'video-call-window/media-capture-changed'
      );
      const listener = call[1] as (event: unknown, state: unknown) => void;

      listener({}, { camera: 'yes' });

      expect(dispatch).not.toHaveBeenCalled();
    });
  });

  // -------------------------------------------------------------------------
  // teardown: the 'closed' event clears the videoCall media capture source for
  // a shared session, so the tab indicator drops when the call window closes.
  // -------------------------------------------------------------------------
  it("clears the 'videoCall' media capture source on window close (shared session)", async () => {
    getServerUrlByWebContentsId.mockReturnValue('https://chat.example');
    const { openWindow } = await loadModule();
    await open(openWindow, makeCallerWc(1));

    fire(createdWindows[0].listeners, 'closed');

    expect(dispatch).toHaveBeenCalledWith({
      type: 'webview/media-capture-changed',
      payload: {
        url: 'https://chat.example',
        source: 'videoCall',
        state: null,
      },
    });
  });

  it('does not dispatch a clear on close for a fallback (non-shared) session', async () => {
    getServerUrlByWebContentsId.mockReturnValue(undefined);
    const { openWindow } = await loadModule();
    await open(openWindow, makeCallerWc(1));

    fire(createdWindows[0].listeners, 'closed');

    expect(dispatch).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'webview/media-capture-changed' })
    );
  });

  // -------------------------------------------------------------------------
  // get-provider-sync: 'video-call-window/get-provider-sync' (ipcMain.on)
  // -------------------------------------------------------------------------
  it('writes the current provider name to event.returnValue', async () => {
    getServerUrlByWebContentsId.mockReturnValue('https://chat.example');
    const { openWindow } = await loadModule();
    const electron = (await import('electron')) as any;
    const call = electron.ipcMain.on.mock.calls.find(
      ([channel]: [string]) => channel === 'video-call-window/get-provider-sync'
    );
    expect(call).toBeDefined();
    const listener = call[1] as (event: { returnValue: unknown }) => void;

    const eventBeforeOpen = { returnValue: undefined as unknown };
    listener(eventBeforeOpen);
    expect(eventBeforeOpen.returnValue).toBeNull();

    await open(openWindow, makeCallerWc(1), 'https://meet.example/room', {
      providerName: 'jitsi',
    });

    const eventAfterOpen = { returnValue: undefined as unknown };
    listener(eventAfterOpen);
    expect(eventAfterOpen.returnValue).toBe('jitsi');

    const previous = createdWindows[0];
    previous.close.mockImplementation(() => fire(previous.listeners, 'closed'));
    await open(openWindow, makeCallerWc(1), 'https://meet.example/other', {
      providerName: 'pexip',
    });
    listener(eventAfterOpen);
    expect(eventAfterOpen.returnValue).toBe('pexip');
  });

  // -------------------------------------------------------------------------
  // same-conference reopen: focus the existing window instead of recreating
  // -------------------------------------------------------------------------
  describe('same-conference reopen', () => {
    it('focuses the existing window (no recreate, no close) for the same URL', async () => {
      getServerUrlByWebContentsId.mockReturnValue('https://chat.example');
      const { openWindow } = await loadModule();

      await open(openWindow, makeCallerWc(1), 'https://meet.example/room-x');
      expect(createdWindows).toHaveLength(1);
      const win = createdWindows[0] as any;

      await open(openWindow, makeCallerWc(1), 'https://meet.example/room-x');

      expect(createdWindows).toHaveLength(1); // not recreated
      expect(win.close).not.toHaveBeenCalled();
      expect(win.show).toHaveBeenCalledTimes(1);
      expect(win.focus).toHaveBeenCalledTimes(1);
    });

    it('refuses another workspace’s room request and focuses the owner’s call', async () => {
      getServerUrlByWebContentsId.mockImplementation((id: number) =>
        id === 1 ? 'https://a.example' : 'https://b.example'
      );
      const { openWindow } = await loadModule();
      const url = 'https://meet.example/conference/shared';
      const options = { requireWorkspaceSession: true };
      await open(openWindow, makeCallerWc(1), url, options);
      const win = createdWindows[0] as unknown as FakeBrowserWindow;
      await open(openWindow, makeCallerWc(2), url, options);
      expect(win.close).not.toHaveBeenCalled();
      expect(win.focus).not.toHaveBeenCalled();
      expect(createdWindows).toHaveLength(1);
      await open(openWindow, makeCallerWc(1), url, options);
      expect(win.focus).toHaveBeenCalledTimes(1);
    });

    it('restores first when the existing window is minimized', async () => {
      getServerUrlByWebContentsId.mockReturnValue('https://chat.example');
      const { openWindow } = await loadModule();

      await open(openWindow, makeCallerWc(1), 'https://meet.example/room-y');
      const win = createdWindows[0] as any;
      win.isMinimized.mockReturnValue(true);

      await open(openWindow, makeCallerWc(1), 'https://meet.example/room-y');

      expect(win.restore).toHaveBeenCalledTimes(1);
      expect(win.focus).toHaveBeenCalledTimes(1);
      expect(createdWindows).toHaveLength(1);
    });

    it('recreates the window for a different conference URL', async () => {
      getServerUrlByWebContentsId.mockReturnValue('https://chat.example');
      const { openWindow } = await loadModule();

      await open(openWindow, makeCallerWc(1), 'https://meet.example/room-1');
      const first = createdWindows[0] as any;

      await open(openWindow, makeCallerWc(1), 'https://meet.example/room-2');

      expect(createdWindows).toHaveLength(2);
      expect(first.close).toHaveBeenCalled();
    });
  });

  // -------------------------------------------------------------------------
  // external links from the conference webview -> system browser
  // -------------------------------------------------------------------------
  describe('conference webview external links', () => {
    const attachGuest = async (sharedSession = true) => {
      getServerUrlByWebContentsId.mockReturnValue(
        sharedSession ? 'https://chat.example' : undefined
      );
      const { openWindow } = await loadModule();
      await open(openWindow, makeCallerWc(1), 'https://meet.example/room');

      const guest = {
        setWindowOpenHandler: jest.fn(),
        on: jest.fn(),
        session: {
          setDisplayMediaRequestHandler: jest.fn(),
          setPermissionRequestHandler: jest.fn(),
        },
        isDestroyed: jest.fn(() => false),
      };
      // did-attach-webview is registered on the host window's webContents.
      fire(
        createdWindows[0].webContents.listeners,
        'did-attach-webview',
        {},
        guest
      );
      return guest;
    };

    it('allows http(s) popups as sandboxed Electron child windows (SSO/IdP flow)', async () => {
      const guest = await attachGuest();
      expect(guest.setWindowOpenHandler).toHaveBeenCalledTimes(1);
      const handler = guest.setWindowOpenHandler.mock.calls[0][0];

      const result = handler({
        url: 'https://example.com/page',
        disposition: 'new-window',
      });
      expect(result.action).toBe('allow');
      expect(result.overrideBrowserWindowOptions.webPreferences).toMatchObject({
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      });

      const { openExternal } = (await import(
        '../../utils/browserLauncher'
      )) as any;
      expect(openExternal).not.toHaveBeenCalled();
    });

    it('attaches the conference webview without Node and with context isolation', async () => {
      getServerUrlByWebContentsId.mockReturnValue('https://chat.example');
      const { openWindow } = await loadModule();
      await open(openWindow, makeCallerWc(1), 'https://meet.example/room');
      const webPreferences = {
        nodeIntegration: true,
        nodeIntegrationInSubFrames: true,
        contextIsolation: false,
      };

      fire(
        createdWindows[0].webContents.listeners,
        'will-attach-webview',
        {},
        webPreferences
      );

      expect(webPreferences).toMatchObject({
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,
        contextIsolation: true,
      });
    });

    it('does not open a URL whose protocol is not allowed', async () => {
      const { isProtocolAllowed } = (await import(
        '../../navigation/main'
      )) as any;
      const { openExternal } = (await import(
        '../../utils/browserLauncher'
      )) as any;
      await loadModule();
      isProtocolAllowed.mockResolvedValueOnce(false);

      await handleRegistry.get('video-call-window/open-url')?.(
        makeCallerWc(1),
        'file:///C:/payload.exe'
      );

      expect(isProtocolAllowed).toHaveBeenCalledWith('file:///C:/payload.exe');
      expect(openExternal).not.toHaveBeenCalled();
    });

    it('opens the screen recording settings without asking about the protocol', async () => {
      const { isProtocolAllowed } = (await import(
        '../../navigation/main'
      )) as any;
      const { openExternal } = (await import(
        '../../utils/browserLauncher'
      )) as any;
      await loadModule();

      await handleRegistry.get('video-call-window/open-url')?.(
        makeCallerWc(1),
        'ms-settings:privacy-screencapture'
      );

      expect(isProtocolAllowed).not.toHaveBeenCalled();
      expect(openExternal).toHaveBeenCalledWith(
        'ms-settings:privacy-screencapture'
      );
    });

    it('routes tab-disposition http(s) popups to the system browser and denies the Electron window', async () => {
      const guest = await attachGuest();
      const handler = guest.setWindowOpenHandler.mock.calls[0][0];

      expect(
        handler({
          url: 'https://example.com/page',
          disposition: 'foreground-tab',
        })
      ).toEqual({
        action: 'deny',
      });
      const { openExternal } = (await import(
        '../../utils/browserLauncher'
      )) as any;
      await flushPromises();
      expect(openExternal).toHaveBeenCalledWith('https://example.com/page');
    });

    it('allows in-app (non-external) popups', async () => {
      const guest = await attachGuest();
      const handler = guest.setWindowOpenHandler.mock.calls[0][0];

      expect(
        handler({ url: 'about:blank', disposition: 'new-window' })
      ).toEqual({ action: 'allow' });
      expect(
        handler({
          url: 'blob:https://meet.example/abc',
          disposition: 'new-window',
        })
      ).toEqual({
        action: 'allow',
      });
    });

    it('denies dangerous popup schemes', async () => {
      const guest = await attachGuest();
      const handler = guest.setWindowOpenHandler.mock.calls[0][0];

      expect(
        handler({ url: 'javascript:alert(1)', disposition: 'new-window' })
      ).toEqual({
        action: 'deny',
      });
      expect(
        handler({ url: 'file:///etc/passwd', disposition: 'new-window' })
      ).toEqual({
        action: 'deny',
      });
      expect(
        handler({
          url: 'data:text/html,<script>1</script>',
          disposition: 'new-window',
        })
      ).toEqual({
        action: 'deny',
      });
      expect(
        handler({ url: 'smb://share/path', disposition: 'new-window' })
      ).toEqual({ action: 'deny' });
    });

    it('registers will-navigate and will-redirect handlers on the guest webview', async () => {
      const guest = await attachGuest();
      expect(guest.on).toHaveBeenCalledWith(
        'will-navigate',
        expect.any(Function)
      );
      expect(guest.on).toHaveBeenCalledWith(
        'will-redirect',
        expect.any(Function)
      );
    });

    it('will-redirect: denies a redirect to a dangerous scheme and sends it to the system browser, but leaves http(s) alone', async () => {
      const guest = await attachGuest();
      const willRedirectHandler = guest.on.mock.calls.find(
        ([event]: [string]) => event === 'will-redirect'
      )[1];

      const { openExternal } = (await import(
        '../../utils/browserLauncher'
      )) as any;

      const dangerousEvent = { preventDefault: jest.fn() };
      willRedirectHandler(dangerousEvent, 'smb://share/path');
      expect(dangerousEvent.preventDefault).toHaveBeenCalledTimes(1);
      await flushPromises();
      expect(openExternal).toHaveBeenCalledWith('smb://share/path');

      const httpEvent = { preventDefault: jest.fn() };
      willRedirectHandler(httpEvent, 'https://example.com/page');
      expect(httpEvent.preventDefault).not.toHaveBeenCalled();
    });

    it('registers a did-create-window handler that wires the popup child window with the guest policy, recursively for descendant popups', async () => {
      const guest = await attachGuest();
      expect(guest.on).toHaveBeenCalledWith(
        'did-create-window',
        expect.any(Function)
      );
      const didCreateWindowHandler = guest.on.mock.calls.find(
        ([event]: [string]) => event === 'did-create-window'
      )[1];

      const makeFakeChild = () => ({
        once: jest.fn(),
        show: jest.fn(),
        webContents: {
          setWindowOpenHandler: jest.fn(),
          on: jest.fn(),
        },
      });

      const childWindow = makeFakeChild();

      didCreateWindowHandler(childWindow, { url: 'https://idp.example/sso' });

      expect(
        childWindow.webContents.setWindowOpenHandler
      ).toHaveBeenCalledTimes(1);
      expect(childWindow.webContents.on).toHaveBeenCalledWith(
        'will-navigate',
        expect.any(Function)
      );
      expect(childWindow.webContents.on).toHaveBeenCalledWith(
        'will-redirect',
        expect.any(Function)
      );
      expect(childWindow.webContents.on).toHaveBeenCalledWith(
        'did-create-window',
        expect.any(Function)
      );

      expect(childWindow.once).toHaveBeenCalledWith(
        'ready-to-show',
        expect.any(Function)
      );
      const readyToShowCallback = childWindow.once.mock.calls.find(
        ([event]: [string]) => event === 'ready-to-show'
      )[1];
      expect(childWindow.show).not.toHaveBeenCalled();
      readyToShowCallback();
      expect(childWindow.show).toHaveBeenCalledTimes(1);

      // A popup opened FROM the child (a grandchild) must get the same
      // wiring — the recursive did-create-window registration above is what
      // makes that happen.
      const childDidCreateWindowHandler =
        childWindow.webContents.on.mock.calls.find(
          ([event]: [string]) => event === 'did-create-window'
        )[1];

      const grandchildWindow = makeFakeChild();
      childDidCreateWindowHandler(grandchildWindow, {
        url: 'https://idp.example/sso/nested',
      });

      expect(
        grandchildWindow.webContents.setWindowOpenHandler
      ).toHaveBeenCalledTimes(1);
      expect(grandchildWindow.webContents.on).toHaveBeenCalledWith(
        'will-navigate',
        expect.any(Function)
      );
      expect(grandchildWindow.webContents.on).toHaveBeenCalledWith(
        'will-redirect',
        expect.any(Function)
      );
      expect(grandchildWindow.webContents.on).toHaveBeenCalledWith(
        'did-create-window',
        expect.any(Function)
      );

      expect(grandchildWindow.once).toHaveBeenCalledWith(
        'ready-to-show',
        expect.any(Function)
      );
      const grandchildReadyToShowCallback =
        grandchildWindow.once.mock.calls.find(
          ([event]: [string]) => event === 'ready-to-show'
        )[1];
      expect(grandchildWindow.show).not.toHaveBeenCalled();
      grandchildReadyToShowCallback();
      expect(grandchildWindow.show).toHaveBeenCalledTimes(1);
    });

    it('leaves the host window popup policy unchanged: http(s) still denied + sent to the system browser', async () => {
      await attachGuest();

      // The host window's webContents (createdWindows[0].webContents) has its
      // window-open handler registered twice (an smb-only guard, then the
      // shared handleVideoCallWindowOpen wrapper) — the last registration is
      // the one Electron actually uses.
      const hostSetWindowOpenHandler =
        createdWindows[0].webContents.setWindowOpenHandler;
      expect(hostSetWindowOpenHandler.mock.calls.length).toBeGreaterThanOrEqual(
        2
      );
      const hostHandler =
        hostSetWindowOpenHandler.mock.calls[
          hostSetWindowOpenHandler.mock.calls.length - 1
        ][0];

      expect(hostHandler({ url: 'https://example.com/page' })).toEqual({
        action: 'deny',
      });
      const { openExternal } = (await import(
        '../../utils/browserLauncher'
      )) as any;
      expect(openExternal).toHaveBeenCalledWith('https://example.com/page');
    });

    it('installs a media permission handler on the fallback (isolated) webview session', async () => {
      const { handleMediaPermissionRequest } = (await import(
        '../../ui/main/mediaPermissions'
      )) as any;
      const guest = await attachGuest(false);

      expect(guest.session.setPermissionRequestHandler).toHaveBeenCalledTimes(
        1
      );
      const permissionHandler =
        guest.session.setPermissionRequestHandler.mock.calls[0][0];
      const callback = jest.fn();
      await permissionHandler({}, 'media', callback, {
        mediaTypes: ['audio', 'video'],
      });
      expect(handleMediaPermissionRequest).toHaveBeenCalledWith(
        ['audio', 'video'],
        expect.anything(),
        'initiateCall',
        callback
      );
    });

    it('does NOT install a webview permission handler on a shared session', async () => {
      const guest = await attachGuest(true);
      expect(guest.session.setPermissionRequestHandler).not.toHaveBeenCalled();
    });
  });

  // -------------------------------------------------------------------------
  // open — the same conference focuses the open window instead of recreating it
  // -------------------------------------------------------------------------
  describe('reopening the conference the window is already on', () => {
    const startUrl = 'https://chat.example/conference/new?rid=room-1';
    const conferenceUrl = 'https://chat.example/conference/call-1';

    /** The webview inside the open call window, showing `shown`. */
    const showInWebview = async (shown: string) => {
      const { webContents } = (await import('electron')) as any;
      const host = createdWindows[0].webContents;
      webContents.getAllWebContents.mockReturnValue([
        {
          hostWebContents: host,
          getURL: jest.fn(() => shown),
          isDestroyed: jest.fn(() => false),
        },
      ]);
    };

    it('focuses the window opened for the same URL', async () => {
      getServerUrlByWebContentsId.mockReturnValue('https://chat.example');
      const { openWindow } = await loadModule();
      await open(openWindow, makeCallerWc(1), conferenceUrl);

      await open(openWindow, makeCallerWc(1), conferenceUrl);

      expect(createdWindows).toHaveLength(1);
      expect((createdWindows[0] as any).close).not.toHaveBeenCalled();
      expect((createdWindows[0] as any).focus).toHaveBeenCalled();
    });

    // A call the user starts opens at the start page, which replaces its own
    // address with the conference's once the conference exists — so the URL the
    // window was opened for no longer names the call it is in.
    it('focuses the window whose webview has moved in-page to the conference', async () => {
      getServerUrlByWebContentsId.mockReturnValue('https://chat.example');
      const { openWindow } = await loadModule();
      await open(openWindow, makeCallerWc(1), startUrl);
      await showInWebview(conferenceUrl);

      await open(openWindow, makeCallerWc(1), conferenceUrl);

      expect(createdWindows).toHaveLength(1);
      expect((createdWindows[0] as any).close).not.toHaveBeenCalled();
      expect((createdWindows[0] as any).focus).toHaveBeenCalled();
    });

    it('replaces the window for a different conference', async () => {
      getServerUrlByWebContentsId.mockReturnValue('https://chat.example');
      const { openWindow } = await loadModule();
      await open(openWindow, makeCallerWc(1), startUrl);
      await showInWebview(conferenceUrl);

      await open(
        openWindow,
        makeCallerWc(1),
        'https://chat.example/conference/call-2'
      );

      expect((createdWindows[0] as any).close).toHaveBeenCalled();
      expect(createdWindows).toHaveLength(2);
    });
  });

  // -------------------------------------------------------------------------
  // open-screen-picker: the relay of the picker response to the caller
  // -------------------------------------------------------------------------
  describe('open-screen-picker', () => {
    const CHANNEL = 'video-call-window/screen-sharing-source-responded';

    const makePickerCaller = () => {
      const listeners: Record<string, Array<(...a: any[]) => void>> = {};
      return {
        isDestroyed: jest.fn(() => false),
        send: jest.fn(),
        once: jest.fn((event: string, fn: any) => {
          (listeners[event] ??= []).push(fn);
        }),
        removeListener: jest.fn(),
        listeners,
      };
    };

    const setup = async () => {
      getServerUrlByWebContentsId.mockReturnValue('https://chat.example');
      const { openWindow } = await loadModule();
      await open(openWindow, makeCallerWc(1));
      const handler = handleRegistry.get(
        'video-call-window/open-screen-picker'
      );
      if (!handler) throw new Error('open-screen-picker not registered');
      const electron = (await import('electron')) as any;
      const relayListeners = () =>
        electron.ipcMain.on.mock.calls
          .filter(([channel]: [string]) => channel === CHANNEL)
          .map(([, fn]: [string, any]) => fn);
      return { handler, ipcMain: electron.ipcMain, relayListeners };
    };

    it('relays the picker response to the caller and removes the relay', async () => {
      const { handler, ipcMain, relayListeners } = await setup();
      const caller = makePickerCaller();

      await expect(handler(caller)).resolves.toEqual({ success: true });
      const [relay] = relayListeners();
      relay({}, 'screen:1');

      expect(caller.send).toHaveBeenCalledWith(CHANNEL, 'screen:1');
      expect(ipcMain.removeListener).toHaveBeenCalledWith(CHANNEL, relay);
    });

    it('removes the relay of an unanswered request when a new request starts', async () => {
      const { handler, ipcMain, relayListeners } = await setup();
      const first = makePickerCaller();
      const second = makePickerCaller();

      await handler(first);
      await handler(second);

      const [firstRelay, secondRelay] = relayListeners();
      expect(ipcMain.removeListener).toHaveBeenCalledWith(CHANNEL, firstRelay);
      expect(ipcMain.removeListener).not.toHaveBeenCalledWith(
        CHANNEL,
        secondRelay
      );
    });

    it('removes the relay when the caller is destroyed before a response', async () => {
      const { handler, ipcMain, relayListeners } = await setup();
      const caller = makePickerCaller();

      await handler(caller);
      const [relay] = relayListeners();
      caller.isDestroyed.mockReturnValue(true);
      fire(caller.listeners, 'destroyed');

      expect(ipcMain.removeListener).toHaveBeenCalledWith(CHANNEL, relay);
    });

    it('removes the relay when the caller renderer is gone before a response', async () => {
      const { handler, ipcMain, relayListeners } = await setup();
      const caller = makePickerCaller();

      await handler(caller);
      const [relay] = relayListeners();
      fire(caller.listeners, 'render-process-gone');

      expect(ipcMain.removeListener).toHaveBeenCalledWith(CHANNEL, relay);
      expect(caller.removeListener).toHaveBeenCalledWith(
        'render-process-gone',
        expect.any(Function)
      );
    });

    it('cancels the unanswered request of a different caller when a new request starts', async () => {
      const { handler } = await setup();
      const first = makePickerCaller();
      const second = makePickerCaller();

      await handler(first);
      await handler(second);

      expect(first.send).toHaveBeenCalledWith(CHANNEL, null);
      expect(second.send).not.toHaveBeenCalled();
    });

    it('does not cancel the new request when the same caller asks again', async () => {
      const { handler } = await setup();
      const caller = makePickerCaller();

      await handler(caller);
      await handler(caller);

      expect(caller.send).not.toHaveBeenCalled();
    });
  });

  describe('isSameConferenceUrl', () => {
    it.each([
      [
        'a different fragment',
        'https://meet.example/room#config.startWithAudioMuted=true',
        'https://meet.example/room',
        true,
      ],
      [
        'a different query',
        'https://chat.example/conference/new?rid=room-1',
        'https://chat.example/conference/new?rid=room-2',
        false,
      ],
      [
        'a different path',
        'https://chat.example/conference/call-1',
        'https://chat.example/conference/call-2',
        false,
      ],
      [
        'a different origin',
        'https://chat.example/conference/call-1',
        'https://other.example/conference/call-1',
        false,
      ],
      [
        'an unparseable URL',
        'not a url',
        'https://chat.example/conference/call-1',
        false,
      ],
    ])('compares URLs with %s', async (_case, a, b, expected) => {
      const { mod } = await loadModule();

      expect(mod.isSameConferenceUrl(a, b)).toBe(expected);
    });
  });
});
