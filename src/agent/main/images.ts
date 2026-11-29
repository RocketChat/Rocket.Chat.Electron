import type { AgentImageResolution as ImageResolution } from '../common';

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

const MAX_REDIRECTS = 3;

// A body without Content-Length is read in parts and dropped at the limit, never held whole.
const readAtMost = async (response: Response, limit: number) => {
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    // eslint-disable-next-line no-await-in-loop -- each part comes after the previous one
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks);
    size += value.byteLength;
    if (size > limit) {
      // eslint-disable-next-line no-await-in-loop -- the loop ends here
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
};

/**
 * Turns an image URL from the agent's answer into something the view can show.
 * Workspace images load with the access token. Any other host loads only after
 * the user approves its URL, because the agent can be made to put private text in it.
 */
export const resolveAgentImage = async ({
  src,
  workspaceUrl,
  credentials,
  isSeen,
  approved,
  fetchImpl = fetch,
}: {
  src: string;
  workspaceUrl: string;
  credentials: { userId: string; token: string } | null;
  isSeen: (url: string) => boolean;
  approved: boolean;
  fetchImpl?: typeof fetch;
}): Promise<ImageResolution> => {
  let url: URL;
  try {
    url = new URL(src, workspaceUrl);
  } catch {
    return { kind: 'failed', url: src, reason: 'invalid-url' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { kind: 'failed', url: url.href, reason: 'invalid-url' };
  }
  const workspaceOrigin = new URL(workspaceUrl).origin;
  const external = url.origin !== workspaceOrigin;
  if (external && !approved) {
    return { kind: 'ask', url: url.href, seen: isSeen(url.href) };
  }

  const failed = (reason: string): ImageResolution => ({
    kind: 'failed',
    url: url.href,
    reason,
  });

  // Redirects are followed by hand: file storage can redirect to another host,
  // and the access token must never go there.
  let target = url;
  let response: Response | undefined;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const headers: Record<string, string> =
      credentials && target.origin === workspaceOrigin
        ? {
            'x-user-id': credentials.userId,
            'x-auth-token': credentials.token,
            // Avatars read the login from cookies when the workspace hides them from guests.
            'cookie': `rc_uid=${credentials.userId}; rc_token=${credentials.token}`,
          }
        : {};
    // eslint-disable-next-line no-await-in-loop -- each hop depends on the previous answer
    response = await fetchImpl(target, { headers, redirect: 'manual' });
    const location = response.headers.get('location');
    if (response.status < 300 || response.status >= 400 || !location) break;
    target = new URL(location, target);
    response = undefined;
  }
  if (!response) return failed('too-many-redirects');
  if (!response.ok) return failed(`http-${response.status}`);

  const type = response.headers.get('content-type')?.split(';')[0].trim();
  if (!type?.startsWith('image/')) return failed('not-an-image');
  if (Number(response.headers.get('content-length')) > MAX_IMAGE_BYTES) {
    return failed('too-large');
  }
  const bytes = await readAtMost(response, MAX_IMAGE_BYTES);
  if (!bytes) return failed('too-large');
  return {
    kind: 'loaded',
    dataUrl: `data:${type};base64,${bytes.toString('base64')}`,
    url: url.href,
    external,
    seen: !external || isSeen(url.href),
  };
};

const EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
};

/** The file to save for an image the view shows; null when the data is not an image. */
export const imageFileFromDataUrl = (dataUrl: string, name: string) => {
  const match = /^data:(image\/[\w.+-]+);base64,([A-Za-z0-9+/=]*)$/.exec(
    dataUrl
  );
  if (!match) return null;
  const base =
    name
      .replace(/[^\p{L}\p{N} ._-]+/gu, '_')
      .replace(/^[\s.]+|[\s.]+$/g, '')
      .slice(0, 80) || 'image';
  return {
    fileName: `${base}.${EXTENSIONS[match[1]] ?? 'img'}`,
    bytes: Buffer.from(match[2], 'base64'),
  };
};
