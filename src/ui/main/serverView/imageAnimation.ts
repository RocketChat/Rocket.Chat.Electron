import { randomUUID } from 'crypto';

import type { Session, WebContents } from 'electron';
import { BrowserWindow, session } from 'electron';
import i18next from 'i18next';

import { watch } from '../../../store';

export const setupImageAnimationPolicy = (contents: WebContents): void => {
  const unwatch = watch(
    ({ isAnimatedImagesEnabled }) => isAnimatedImagesEnabled,
    (enabled) => {
      if (!contents.isDestroyed()) {
        contents.setImageAnimationPolicy(enabled ? 'animate' : 'noAnimation');
      }
    }
  );
  const { session: workspaceSession } = contents;
  contents.once('destroyed', () => {
    previews.get(workspaceSession)?.viewers.forEach((source, viewer) => {
      if (source === contents) viewer.destroy();
    });
    unwatch();
  });
};

export const canViewImageAnimation = (src: string): boolean => {
  try {
    const { protocol, username, password } = new URL(src);
    return !username && !password && ['https:', 'http:'].includes(protocol);
  } catch {
    return false;
  }
};

const previewOrigin = 'https://image-preview.invalid';
const previewDocument =
  '<!doctype html><meta charset="utf-8"><style>' +
  'body{margin:0;display:grid;place-items:center;min-height:100vh;background:#202124}' +
  'img{max-width:100vw;max-height:100vh}</style><img src="./image" alt="">';
const rasterTypes = new Set([
  'image/apng',
  'image/avif',
  'image/bmp',
  'image/gif',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/x-icon',
]);

const previewImages = new Map<string, Response>();
const previews = new WeakMap<
  Session,
  {
    viewers: Map<BrowserWindow, WebContents>;
    wipes: number;
  }
>();
const getPreviews = (workspaceSession: Session) => {
  let state = previews.get(workspaceSession);
  if (!state) {
    state = { viewers: new Map(), wipes: 0 };
    previews.set(workspaceSession, state);
  }
  return state;
};
let previewSession: Session | undefined;

const getPreviewSession = (): Session => {
  if (previewSession) return previewSession;

  const isolatedSession = session.fromPartition('image-animation-preview', {
    cache: false,
  });
  isolatedSession.protocol.handle('https', ({ url }) => {
    if (previewImages.has(url)) {
      return new Response(previewDocument, {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'content-security-policy':
            "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
          'cache-control': 'no-store',
        },
      });
    }

    const documentUrl = url.replace(/image$/, '');
    const image = previewImages.get(documentUrl);
    if (url === `${documentUrl}image` && image) {
      previewImages.delete(documentUrl);
      return image;
    }
    return new Response(null, { status: 404 });
  });

  previewSession = isolatedSession;
  return isolatedSession;
};

export const suspendImageAnimationViewers = (
  workspaceSession: Session
): (() => void) => {
  const state = getPreviews(workspaceSession);
  state.wipes += 1;
  state.viewers.forEach((_, viewer) => viewer.destroy());
  state.viewers.clear();
  return () => {
    state.wipes -= 1;
  };
};

export const viewImageAnimation = async (
  source: WebContents,
  src: string
): Promise<void> => {
  if (source.isDestroyed() || !canViewImageAnimation(src)) {
    return;
  }

  const state = getPreviews(source.session);
  if (state.wipes) return;

  const documentUrl = `${previewOrigin}/${randomUUID()}/`;
  const viewer = new BrowserWindow({
    width: 640,
    height: 480,
    show: false,
    title: i18next.t('contextMenu.viewImageAnimation'),
    autoHideMenuBar: true,
    webPreferences: {
      session: getPreviewSession(),
      imageAnimationPolicy: 'animate',
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      javascript: false,
    },
  });

  state.viewers.set(viewer, source);
  const controller = new AbortController();
  viewer.once('closed', () => {
    controller.abort();
    previewImages.delete(documentUrl);
    state.viewers.delete(viewer);
  });

  viewer.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  viewer.webContents.on('will-navigate', (event) => event.preventDefault());

  try {
    const workspace = new URL(source.getURL());
    const image = new URL(src);
    const authenticated =
      image.protocol === 'https:' && image.origin === workspace.origin;
    const response = await source.session.fetch(src, {
      credentials: authenticated ? 'include' : 'omit',
      redirect: authenticated ? 'error' : 'follow',
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]),
    });
    const type = response.headers
      .get('content-type')
      ?.split(';')[0]
      .trim()
      .toLowerCase();
    if (!state.viewers.has(viewer) || viewer.isDestroyed()) return;
    if (!response.ok || !response.body || !type || !rasterTypes.has(type)) {
      viewer.destroy();
      return;
    }

    // Only the image subresource receives the stream. The viewer never
    // navigates to the server's response or sees its attachment headers.
    previewImages.set(
      documentUrl,
      new Response(response.body, {
        headers: { 'content-type': type, 'cache-control': 'no-store' },
      })
    );
    await viewer.loadURL(documentUrl);
    if (state.viewers.has(viewer) && !viewer.isDestroyed()) viewer.show();
  } catch {
    if (!viewer.isDestroyed()) viewer.destroy();
  }
};
