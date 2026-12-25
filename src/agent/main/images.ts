import { BlockList, isIP, isIPv6 } from 'node:net';

import type { NativeImage } from 'electron';
import { nativeImage } from 'electron';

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
 * A URL or path from workspace data, resolved on the workspace. The server writes most paths,
 * such as `/file-upload/…`, from the site root without the sub-path the workspace is served
 * under, and some with it.
 */
export const workspaceUrlOf = (path: string, workspaceUrl: string): URL => {
  const base = new URL(workspaceUrl.replace(/\/?$/, '/'));
  return /^\/[^/]/.test(path) && !path.startsWith(base.pathname)
    ? new URL(path.slice(1), base)
    : new URL(path, base);
};

/**
 * Whether a URL names a file the workspace stores. Only these paths may get the
 * access token: any other path of the workspace can be an API call.
 */
export const isWorkspaceFile = (
  url: URL,
  workspaceUrl: string,
  { avatars = false } = {}
) => {
  const workspace = new URL(workspaceUrl);
  const basePath = workspace.pathname.replace(/\/$/, '');
  const files = avatars
    ? /^\/(?:file-upload|ufs|avatar)\//
    : /^\/(?:file-upload|ufs)\//;
  return (
    url.origin === workspace.origin &&
    url.pathname.startsWith(basePath) &&
    files.test(url.pathname.slice(basePath.length)) &&
    // A proxy that decodes an encoded `/`, `\` or `.` could resolve the path to an API route.
    !/%(?:2f|5c|2e)/i.test(url.pathname)
  );
};

const PRIVATE_ADDRESSES = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
] as const) {
  PRIVATE_ADDRESSES.addSubnet(network, prefix, 'ipv4');
}
for (const [network, prefix] of [
  // The unspecified address and the loopback address.
  ['::', 127],
  ['fc00::', 7],
  ['fe80::', 10],
] as const) {
  PRIVATE_ADDRESSES.addSubnet(network, prefix, 'ipv6');
}

/**
 * Whether a URL names an address inside the user's own network or computer.
 * shortcut: a public name that resolves to a private address is not detected; resolve the
 * name before the request if that matters.
 */
const isPrivateAddress = ({ hostname }: URL) => {
  const host = hostname.replace(/^\[|\]$/g, '');
  // An IPv4 address written as IPv6 also matches the IPv4 networks.
  return isIP(host)
    ? PRIVATE_ADDRESSES.check(host, isIPv6(host) ? 'ipv6' : 'ipv4')
    : /(?:^|\.)localhost\.?$/.test(host);
};

/**
 * Turns an image URL from the agent's answer into something the view can show.
 * Stored workspace files load with the access token. Any other host loads only after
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
  /**
   * `fileToken` is the login token of the workspace view. Files take only a login token,
   * so an OAuth access token cannot read them.
   */
  credentials: { userId: string; token: string; fileToken?: string } | null;
  isSeen: (url: string) => boolean;
  approved: boolean;
  fetchImpl?: typeof fetch;
}): Promise<ImageResolution> => {
  let url: URL;
  try {
    url = workspaceUrlOf(src, workspaceUrl);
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
  // Any other path of the workspace loads without the token, as a public image such as a custom emoji.
  const isFile = (target: URL) =>
    isWorkspaceFile(target, workspaceUrl, { avatars: true });

  // Redirects are followed by hand: file storage can redirect to another host,
  // and the access token must never go there.
  let target = url;
  // Only the file storage of the workspace may be on another host.
  let isStored = isFile(url);
  let response: Response | undefined;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const headers: Record<string, string> =
      credentials && isFile(target)
        ? {
            'x-user-id': credentials.userId,
            'x-auth-token': credentials.fileToken ?? credentials.token,
            // Avatars read the login from cookies when the workspace hides them from guests.
            'cookie': `rc_uid=${credentials.userId}; rc_token=${
              credentials.fileToken ?? credentials.token
            }`,
          }
        : {};
    // eslint-disable-next-line no-await-in-loop -- each hop depends on the previous answer
    response = await fetchImpl(target, { headers, redirect: 'manual' });
    const location = response.headers.get('location');
    if (response.status < 300 || response.status >= 400 || !location) break;
    const next = new URL(location, target);
    // The user approved a public address, not one inside their network. The workspace itself
    // and its file storage can be in a private network.
    if (
      target.origin !== workspaceOrigin &&
      !isPrivateAddress(target) &&
      isPrivateAddress(next)
    ) {
      return failed('private-address');
    }
    // Any other address of the workspace could send the image anywhere without a question.
    if (!approved && !isStored && next.origin !== target.origin) {
      return failed('other-host');
    }
    target = next;
    isStored ||= isFile(target);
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

/** An image as an MCP tool result carries it. */
export type AgentImage = { data: string; mimeType: string };

// The image types that the Claude API reads.
const AGENT_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);

// The Claude API scales a longer edge down to about this size, and makes small text unreadable.
export const MAX_TILE_EDGE = 1568;
const MAX_TILES = 4;
// The parts overlap, so a line of text at a cut shows whole in one of them.
const TILE_OVERLAP = 48;
// The API refuses an image over 5 MB of base64.
const MAX_TILE_BYTES = 3.75 * 1024 * 1024;

const encode = (image: NativeImage): AgentImage => {
  const png = image.toPNG();
  return png.length <= MAX_TILE_BYTES
    ? { data: png.toString('base64'), mimeType: 'image/png' }
    : { data: image.toJPEG(85).toString('base64'), mimeType: 'image/jpeg' };
};

/**
 * The image as the agent reads it best. A small image of a type the agent reads goes as it is.
 * A larger one is scaled until its short edge fits, and a long one is cut into parts along its
 * long edge, so the text in a long screenshot stays readable.
 */
export const agentImagesOf = (resolution: ImageResolution): AgentImage[] => {
  if (resolution.kind === 'ask') {
    throw new Error('The agent can look only at images of this workspace.');
  }
  if (resolution.kind === 'failed') {
    throw new Error(`The image did not load (${resolution.reason}).`);
  }
  const [, mimeType = '', data = ''] =
    /^data:([^;]+);base64,(.*)$/.exec(resolution.dataUrl) ?? [];
  const readable =
    AGENT_IMAGE_TYPES.has(mimeType) &&
    Buffer.byteLength(data, 'base64') <= MAX_TILE_BYTES;
  const image = nativeImage.createFromDataURL(resolution.dataUrl);
  if (image.isEmpty()) {
    if (readable) return [{ data, mimeType }];
    throw new Error(
      `The agent cannot look at ${mimeType || 'this'} images. It reads PNG, JPEG, GIF and WebP.`
    );
  }
  const { width, height } = image.getSize();
  const long = Math.max(width, height);
  if (readable && long <= MAX_TILE_EDGE) return [{ data, mimeType }];
  const scale = Math.min(
    1,
    MAX_TILE_EDGE / Math.min(width, height),
    (MAX_TILE_EDGE * MAX_TILES) / long
  );
  const scaled =
    scale < 1
      ? image.resize({
          width: Math.round(width * scale),
          height: Math.round(height * scale),
          quality: 'best',
        })
      : image;
  const size = scaled.getSize();
  const tall = size.height >= size.width;
  const length = tall ? size.height : size.width;
  const count = Math.ceil(length / MAX_TILE_EDGE);
  if (count === 1) return [encode(scaled)];
  const step = Math.ceil(length / count);
  return Array.from({ length: count }, (_, index) => {
    const offset = Math.max(0, index * step - TILE_OVERLAP);
    const extent = Math.min(length, (index + 1) * step) - offset;
    return encode(
      scaled.crop(
        tall
          ? { x: 0, y: offset, width: size.width, height: extent }
          : { x: offset, y: 0, width: extent, height: size.height }
      )
    );
  });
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
