import { EventEmitter } from 'events';

import type { WebContents } from 'electron';
import { BrowserWindow, session } from 'electron';

import { clearWebviewStorageDeletingLoginData } from '../../../servers/cache';
import { watch } from '../../../store';
import {
  canViewImageAnimation,
  suspendImageAnimationViewers,
  setupImageAnimationPolicy,
  viewImageAnimation,
} from './imageAnimation';

jest.mock('./index', () => ({}));
jest.mock('../../../store', () => ({ watch: jest.fn() }));
jest.mock('i18next', () => ({ t: (key: string) => key }));
jest.mock('electron', () => ({
  BrowserWindow: jest.fn(),
  session: { fromPartition: jest.fn() },
}));

const source = () =>
  Object.assign(new EventEmitter(), {
    isDestroyed: jest.fn(() => false),
    setImageAnimationPolicy: jest.fn(),
    session: {
      fetch: jest.fn(),
      clearCache: jest.fn(),
      clearStorageData: jest.fn(),
    },
    reloadIgnoringCache: jest.fn(),
    getURL: () => 'https://workspace.example/channel/general',
  });

const isolatedSession = { protocol: { handle: jest.fn() } };
const asWebContents = (contents: ReturnType<typeof source>) =>
  contents as unknown as WebContents;

const mockViewer = () => {
  const viewer = Object.assign(new EventEmitter(), {
    webContents: { setWindowOpenHandler: jest.fn(), on: jest.fn() },
    loadURL: jest.fn(async (_url: string) => undefined),
    show: jest.fn(),
    isDestroyed: jest.fn(() => false),
    destroy: jest.fn(() => {
      viewer.isDestroyed.mockReturnValue(true);
      viewer.emit('closed');
    }),
  });
  (BrowserWindow as unknown as jest.Mock).mockReturnValueOnce(viewer);
  return viewer;
};

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const imageResponse = () =>
  new Response('GIF89a', { headers: { 'content-type': 'image/gif' } });

beforeEach(() => {
  jest.clearAllMocks();
  (session.fromPartition as jest.Mock).mockReturnValue(isolatedSession);
});

it('sets the initial policy, follows changes and unsubscribes on destruction', () => {
  const contents = source();
  const unsubscribe = jest.fn();
  let update: (enabled: boolean) => void = () => undefined;
  (watch as jest.Mock).mockImplementation((selector, callback) => {
    expect(selector({ isAnimatedImagesEnabled: false })).toBe(false);
    update = callback;
    callback(false);
    return unsubscribe;
  });
  const once = jest.spyOn(contents, 'once');
  setupImageAnimationPolicy(asWebContents(contents));
  expect(contents.setImageAnimationPolicy).toHaveBeenLastCalledWith(
    'noAnimation'
  );
  update(true);
  expect(contents.setImageAnimationPolicy).toHaveBeenLastCalledWith('animate');
  contents.isDestroyed.mockReturnValue(true);
  update(false);
  expect(contents.setImageAnimationPolicy).toHaveBeenCalledTimes(2);
  expect(once).toHaveBeenCalledWith('destroyed', expect.any(Function));
  contents.emit('destroyed');
  expect(unsubscribe).toHaveBeenCalledTimes(1);
});

it.each([
  'file:///etc/passwd',
  'javascript:alert(1)',
  'data:text/html,test',
  'blob:https://127.0.0.1/id',
  'http://user:password@workspace.example/image.gif',
  'invalid',
])('rejects unsafe or unsupported viewer URL %s', async (url) => {
  expect(canViewImageAnimation(url)).toBe(false);
  await viewImageAnimation(asWebContents(source()), url);
  expect(BrowserWindow).not.toHaveBeenCalled();
});

it('fetches with workspace credentials and serves only a local page and image', async () => {
  const contents = source();
  const viewer = mockViewer();
  const src = 'https://workspace.example/avatar/user';
  contents.session.fetch.mockResolvedValue(
    new Response('GIF89a', {
      headers: {
        'content-type': 'image/gif',
        'content-disposition': 'attachment; filename="example.md"',
      },
    })
  );

  await viewImageAnimation(asWebContents(contents), src);

  expect(contents.session.fetch).toHaveBeenCalledWith(
    src,
    expect.objectContaining({
      credentials: 'include',
      redirect: 'error',
      signal: expect.any(AbortSignal),
    })
  );
  expect(BrowserWindow).toHaveBeenCalledWith(
    expect.objectContaining({
      webPreferences: expect.objectContaining({
        session: isolatedSession,
        imageAnimationPolicy: 'animate',
        javascript: false,
        nodeIntegration: false,
        sandbox: true,
        contextIsolation: true,
      }),
    })
  );
  const [[url]] = viewer.loadURL.mock.calls;
  expect(url).toMatch(/^https:\/\/image-preview\.invalid\//);
  const [[scheme, handle]] = isolatedSession.protocol.handle.mock.calls;
  expect(scheme).toBe('https');
  const page = handle({ url });
  expect(page.headers.get('content-type')).toContain('text/html');
  expect(page.headers.get('content-security-policy')).toContain(
    "default-src 'none'"
  );
  expect(await page.text()).toContain('<img src="./image"');
  const image = handle({ url: new URL('image', url).href });
  expect(image.headers.get('content-type')).toBe('image/gif');
  expect(image.headers.has('content-disposition')).toBe(false);
  expect(await image.text()).toBe('GIF89a');
  expect(handle({ url: src }).status).toBe(404);
  expect(viewer.show).toHaveBeenCalledTimes(1);
  viewer.destroy();
});

it.each(['text/html', 'text/markdown', 'image/svg+xml'])(
  'rejects a %s response without navigating or showing a viewer',
  async (type) => {
    const contents = source();
    const viewer = mockViewer();
    contents.session.fetch.mockResolvedValue(
      new Response('document', { headers: { 'content-type': type } })
    );

    await viewImageAnimation(
      asWebContents(contents),
      'https://workspace.example/image'
    );

    expect(viewer.loadURL).not.toHaveBeenCalled();
    expect(viewer.show).not.toHaveBeenCalled();
    expect(viewer.destroy).toHaveBeenCalledTimes(1);
  }
);

it('closes a viewer with its source and leaves another workspace alone', async () => {
  const first = source();
  const second = source();
  (watch as jest.Mock).mockReturnValue(() => undefined);
  setupImageAnimationPolicy(asWebContents(first));
  setupImageAnimationPolicy(asWebContents(second));
  first.session.fetch.mockResolvedValue(imageResponse());
  second.session.fetch.mockResolvedValue(imageResponse());
  const firstViewer = mockViewer();
  const secondViewer = mockViewer();
  const url = 'https://workspace.example/image.gif';
  await viewImageAnimation(asWebContents(first), url);
  await viewImageAnimation(asWebContents(second), url);

  first.emit('destroyed');
  expect(firstViewer.destroy).toHaveBeenCalledTimes(1);
  expect(secondViewer.destroy).not.toHaveBeenCalled();
  second.emit('destroyed');
  expect(secondViewer.destroy).toHaveBeenCalledTimes(1);
});

it('aborts an in-flight fetch when the workspace closes its viewers', async () => {
  const contents = source();
  const viewer = mockViewer();
  contents.session.fetch.mockImplementation(
    (_src, { signal }) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), {
          once: true,
        });
      })
  );

  const preview = viewImageAnimation(
    asWebContents(contents),
    'https://workspace.example/image.gif'
  );
  suspendImageAnimationViewers(asWebContents(contents).session)();
  await preview;

  expect(viewer.destroy).toHaveBeenCalledTimes(1);
  expect(viewer.loadURL).not.toHaveBeenCalled();
  expect(contents.listenerCount('destroyed')).toBe(0);
});

it('does not open a viewer after the source workspace is destroyed', async () => {
  const contents = source();
  contents.isDestroyed.mockReturnValue(true);
  await viewImageAnimation(
    asWebContents(contents),
    'https://workspace.example/image.gif'
  );
  expect(BrowserWindow).not.toHaveBeenCalled();
});

it.each([
  'http://workspace.example/image.gif',
  'https://cdn.example/image.gif',
])('previews %s without workspace credentials or a referrer', async (url) => {
  const contents = source();
  contents.session.fetch.mockResolvedValue(imageResponse());
  const viewer = mockViewer();
  await viewImageAnimation(asWebContents(contents), url);
  const [[, options]] = contents.session.fetch.mock.calls;
  expect(new Headers(options.headers).has('referer')).toBe(false);
  expect(options.credentials).toBe('omit');
  expect(viewer.show).toHaveBeenCalledTimes(1);
  viewer.destroy();
});

it('blocks previews until all wipes of the same session finish', async () => {
  const contents = source();
  const replacement = source();
  replacement.session = contents.session;
  const url = 'https://workspace.example/image.gif';
  const { fetch, clearStorageData } = contents.session;
  fetch.mockResolvedValue(imageResponse());
  const pending = deferred<void>();
  clearStorageData.mockReturnValueOnce(pending.promise);
  const wipe = clearWebviewStorageDeletingLoginData(asWebContents(contents));
  await viewImageAnimation(asWebContents(contents), url);
  await clearWebviewStorageDeletingLoginData(asWebContents(contents));
  await viewImageAnimation(asWebContents(replacement), url);
  expect(fetch).not.toHaveBeenCalled();
  expect(BrowserWindow).not.toHaveBeenCalled();
  pending.resolve();
  await wipe;
  const viewer = mockViewer();
  await viewImageAnimation(asWebContents(replacement), url);
  expect(viewer.show).toHaveBeenCalledTimes(1);
  viewer.destroy();
});

it('discards a late preview response from a revoked session after cleanup', async () => {
  const contents = source();
  const replacement = source();
  replacement.session = contents.session;
  const response = deferred<Response>();
  contents.session.fetch.mockReturnValue(response.promise);
  const viewer = mockViewer();
  // The response can settle before Electron emits closed.
  viewer.destroy.mockImplementationOnce(() => undefined);
  const preview = viewImageAnimation(
    asWebContents(contents),
    'https://workspace.example/image.gif'
  );
  await clearWebviewStorageDeletingLoginData(asWebContents(replacement));
  response.resolve(imageResponse());
  await preview;
  expect(viewer.loadURL).not.toHaveBeenCalled();
  expect(viewer.show).not.toHaveBeenCalled();
  expect(viewer.destroy).toHaveBeenCalledTimes(1);
});
