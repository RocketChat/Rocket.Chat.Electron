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
  contents.once('destroyed', () => {
    closeImageAnimationViewers(contents);
    unwatch();
  });
};

export const canViewImageAnimation = (src: string): boolean => {
  try {
    return ['https:', 'http:'].includes(new URL(src).protocol);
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
const viewersBySource = new WeakMap<WebContents, Set<BrowserWindow>>();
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

export const closeImageAnimationViewers = (source: WebContents): void => {
  viewersBySource.get(source)?.forEach((viewer) => viewer.destroy());
};

export const viewImageAnimation = async (
  source: WebContents,
  src: string
): Promise<void> => {
  if (source.isDestroyed() || !canViewImageAnimation(src)) {
    return;
  }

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

  const viewers = viewersBySource.get(source) ?? new Set<BrowserWindow>();
  viewersBySource.set(source, viewers);
  viewers.add(viewer);
  const controller = new AbortController();
  viewer.once('closed', () => {
    controller.abort();
    previewImages.delete(documentUrl);
    viewers.delete(viewer);
  });

  viewer.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  viewer.webContents.on('will-navigate', (event) => event.preventDefault());

  try {
    const workspace = new URL(source.getURL());
    const image = new URL(src);
    const sendReferrer =
      canViewImageAnimation(workspace.href) &&
      !(workspace.protocol === 'https:' && image.protocol === 'http:');
    const response = await source.session.fetch(src, {
      credentials: 'include',
      headers: sendReferrer ? { Referer: `${workspace.origin}/` } : {},
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]),
    });
    const type = response.headers
      .get('content-type')
      ?.split(';')[0]
      .trim()
      .toLowerCase();
    if (viewer.isDestroyed()) return;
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
    if (!viewer.isDestroyed()) viewer.show();
  } catch {
    if (!viewer.isDestroyed()) viewer.destroy();
  }
};
