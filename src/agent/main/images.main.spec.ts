import { nativeImage } from 'electron';

import {
  agentImagesOf,
  imageFileFromDataUrl,
  isWorkspaceFile,
  MAX_IMAGE_BYTES,
  MAX_TILE_EDGE,
  resolveAgentImage,
  workspaceUrlOf,
} from './images';

const WORKSPACE = 'https://chat.example.com/';
const credentials = { userId: 'U', token: 'T' };
const png = () =>
  new Response(new Uint8Array([1, 2, 3]), {
    headers: { 'content-type': 'image/png' },
  });

const fetchFrom = (...responses: Response[]) => {
  const fetchImpl = jest.fn(async () => {
    const next = responses.shift();
    if (!next) throw new Error('no more responses');
    return next;
  });
  const calls = () =>
    fetchImpl.mock.calls.map((call) => {
      const [url, init] = call as unknown as [URL, RequestInit];
      return { url: url.href, headers: init.headers };
    });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls };
};

const resolve = (
  src: string,
  fetchImpl: typeof fetch,
  { approved = false, seen = false } = {}
) =>
  resolveAgentImage({
    src,
    workspaceUrl: WORKSPACE,
    credentials,
    approved,
    isSeen: () => seen,
    fetchImpl,
  });

describe('resolveAgentImage', () => {
  it('loads a workspace image with the access token', async () => {
    const { fetchImpl, calls } = fetchFrom(png());

    await expect(resolve('/file-upload/F1/a.png', fetchImpl)).resolves.toEqual({
      kind: 'loaded',
      dataUrl: 'data:image/png;base64,AQID',
      url: `${WORKSPACE}file-upload/F1/a.png`,
      external: false,
      seen: true,
    });
    expect(calls()).toEqual([
      {
        url: `${WORKSPACE}file-upload/F1/a.png`,
        headers: {
          'x-user-id': 'U',
          'x-auth-token': 'T',
          'cookie': 'rc_uid=U; rc_token=T',
        },
      },
    ]);
  });

  it('never sends the token to the host a workspace file redirects to', async () => {
    const { fetchImpl, calls } = fetchFrom(
      new Response(null, {
        status: 302,
        headers: { location: 'https://bucket.example.net/a.png?sig=1' },
      }),
      png()
    );

    const result = await resolve(`${WORKSPACE}file-upload/F1/a.png`, fetchImpl);

    // A redirect to file storage is still an image of the workspace.
    expect(result).toMatchObject({ kind: 'loaded', external: false });
    expect(calls()[1]).toEqual({
      url: 'https://bucket.example.net/a.png?sig=1',
      headers: {},
    });
  });

  it('sends the token only to the stored files of the workspace', async () => {
    const { fetchImpl, calls } = fetchFrom(
      png(),
      new Response(null, {
        status: 302,
        headers: { location: '/chat/api/v1/me' },
      }),
      png()
    );
    const resolveIn = (src: string) =>
      resolveAgentImage({
        src,
        workspaceUrl: 'https://example.org/chat/',
        credentials,
        approved: false,
        isSeen: () => false,
        fetchImpl,
      });

    // An image URL in an answer can name an API route, which the token would authorize.
    await resolveIn('/chat/api/v1/dm.messages?username=bob');
    await resolveIn('/chat/file-upload/F1/a.png');
    expect(calls()).toEqual([
      {
        url: 'https://example.org/chat/api/v1/dm.messages?username=bob',
        headers: {},
      },
      {
        url: 'https://example.org/chat/file-upload/F1/a.png',
        headers: expect.objectContaining({ 'x-auth-token': 'T' }),
      },
      { url: 'https://example.org/chat/api/v1/me', headers: {} },
    ]);
  });

  it.each(['https://evil.example/p.png?d=secret', 'http://10.0.0.5/a.png'])(
    'does not follow a workspace address that is no stored file to another host: %s',
    async (location) => {
      const { fetchImpl, calls } = fetchFrom(
        new Response(null, { status: 302, headers: { location } }),
        png()
      );

      await expect(
        resolve('/_oauth/open?redirect=x', fetchImpl)
      ).resolves.toMatchObject({ kind: 'failed', reason: 'other-host' });
      expect(calls()).toHaveLength(1);
    }
  );

  it('still loads a file that its storage moves to another of its hosts', async () => {
    const to = (location: string) =>
      new Response(null, { status: 307, headers: { location } });
    const { fetchImpl } = fetchFrom(
      to('https://s3.example.net/a.png?sig=1'),
      to('https://s3.eu.example.net/a.png?sig=1'),
      png()
    );

    await expect(
      resolve('/ufs/AmazonS3:Uploads/F1/a.png', fetchImpl)
    ).resolves.toMatchObject({ kind: 'loaded' });
  });

  it('asks before it loads an image from another host, and says where the URL came from', async () => {
    const { fetchImpl, calls } = fetchFrom(png());

    await expect(
      resolve('https://evil.example/p.png?d=secret', fetchImpl, { seen: false })
    ).resolves.toEqual({
      kind: 'ask',
      url: 'https://evil.example/p.png?d=secret',
      seen: false,
    });
    expect(calls()).toEqual([]);

    const approved = await resolve('https://evil.example/p.png', fetchImpl, {
      approved: true,
    });
    expect(approved).toMatchObject({
      kind: 'loaded',
      url: 'https://evil.example/p.png',
      external: true,
      seen: false,
    });
    expect(calls()[0].headers).toEqual({});
  });

  describe('a redirect into a private network', () => {
    const redirect = (location: string) =>
      new Response(null, { status: 302, headers: { location } });

    it.each([
      'http://localhost:8080/a.png',
      'http://printer.localhost/a.png',
      'http://127.0.0.1/a.png',
      'http://2130706433/a.png',
      'http://10.1.2.3/a.png',
      'http://172.31.0.1/a.png',
      'http://192.168.1.1/a.png',
      'http://169.254.169.254/latest/meta-data',
      'http://[::1]/a.png',
      'http://[fd12::1]/a.png',
      'http://[fe80::1]/a.png',
      'http://[::ffff:192.168.1.1]/a.png',
    ])('is refused after an approved public address: %s', async (location) => {
      const { fetchImpl, calls } = fetchFrom(redirect(location), png());

      await expect(
        resolve('https://images.example.net/a.png', fetchImpl, {
          approved: true,
        })
      ).resolves.toMatchObject({ kind: 'failed', reason: 'private-address' });
      expect(calls()).toHaveLength(1);
    });

    it.each([
      ['a workspace file', '/file-upload/F1/a.png', 'http://10.0.0.5/a.png'],
      [
        'an approved private address',
        'http://192.168.1.1/a.png',
        'http://192.168.1.2/a.png',
      ],
      [
        'an approved public address that stays public',
        'https://images.example.net/a.png',
        'http://172.32.0.1/a.png',
      ],
    ])('still loads %s', async (_, src, location) => {
      const { fetchImpl } = fetchFrom(redirect(location), png());

      await expect(
        resolve(src, fetchImpl, { approved: true })
      ).resolves.toMatchObject({ kind: 'loaded' });
    });

    it('still loads a file of a workspace in a private network', async () => {
      const { fetchImpl } = fetchFrom(
        redirect('http://192.168.1.11:9000/a.png'),
        png()
      );

      await expect(
        resolveAgentImage({
          src: '/file-upload/F1/a.png',
          workspaceUrl: 'http://192.168.1.10:3000/',
          credentials,
          approved: false,
          isSeen: () => false,
          fetchImpl,
        })
      ).resolves.toMatchObject({ kind: 'loaded' });
    });
  });

  it('stops reading a body without Content-Length at the size limit', async () => {
    const chunk = new Uint8Array(1024 * 1024);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull: (controller) => {
        sent += chunk.byteLength;
        controller.enqueue(chunk);
      },
    });
    const { fetchImpl } = fetchFrom(
      new Response(body, { headers: { 'content-type': 'image/png' } })
    );

    await expect(
      resolve('/file-upload/F1/endless.png', fetchImpl)
    ).resolves.toMatchObject({
      kind: 'failed',
      reason: 'too-large',
    });
    expect(sent).toBeLessThanOrEqual(MAX_IMAGE_BYTES + 3 * chunk.byteLength);
  });

  it('refuses what is not a small http image', async () => {
    const { fetchImpl } = fetchFrom(
      new Response('<html>', { headers: { 'content-type': 'text/html' } }),
      new Response(new Uint8Array(1), {
        headers: {
          'content-type': 'image/png',
          'content-length': String(MAX_IMAGE_BYTES + 1),
        },
      })
    );

    await expect(
      resolve('/file-upload/F1/page', fetchImpl)
    ).resolves.toMatchObject({
      kind: 'failed',
      reason: 'not-an-image',
    });
    await expect(resolve('/avatar/bob', fetchImpl)).resolves.toMatchObject({
      kind: 'failed',
      reason: 'too-large',
    });
    await expect(
      resolve('file:///etc/passwd', fetchImpl, { approved: true })
    ).resolves.toMatchObject({ kind: 'failed', reason: 'invalid-url' });
  });
});

describe('isWorkspaceFile', () => {
  const at = (path: string) =>
    isWorkspaceFile(new URL(path, 'https://h/'), 'https://h/chat/');

  it('accepts a stored file under the base path only', () => {
    expect(at('/chat/file-upload/F1/a.png')).toBe(true);
    expect(at('/chat-evil/file-upload/F1/a.png')).toBe(false);
    expect(at('/chat/api/v1/me')).toBe(false);
  });

  it('refuses an encoded separator that a proxy could resolve to an API route', () => {
    expect(at('/chat/file-upload/..%2F..%2Fapi%2Fv1%2Fme')).toBe(false);
    expect(at('/chat/file-upload/%2e%2e/%2e%2e/api/v1/me')).toBe(false);
    expect(at('/chat/file-upload/..%5C..%5Capi')).toBe(false);
  });
});

describe('workspaceUrlOf', () => {
  it.each(['https://h/chat/', 'https://h/chat'])(
    'resolves a path from the site root under the sub-path of %s',
    (workspaceUrl) => {
      const of = (path: string) => workspaceUrlOf(path, workspaceUrl).href;

      expect(of('/file-upload/F1/a.png')).toBe(
        'https://h/chat/file-upload/F1/a.png'
      );
      // Some paths already carry the sub-path.
      expect(of('/chat/file-upload/F1/a.png')).toBe(
        'https://h/chat/file-upload/F1/a.png'
      );
      expect(of('https://cdn.example.org/a.png')).toBe(
        'https://cdn.example.org/a.png'
      );
      expect(of('//cdn.example.org/a.png')).toBe(
        'https://cdn.example.org/a.png'
      );
    }
  );

  it('keeps a path of a workspace at the site root', () => {
    expect(workspaceUrlOf('/file-upload/F1/a.png', WORKSPACE).href).toBe(
      `${WORKSPACE}file-upload/F1/a.png`
    );
  });
});

describe('imageFileFromDataUrl', () => {
  it('names the file after the image and decodes its bytes', () => {
    const file = imageFileFromDataUrl(
      'data:image/jpeg;base64,AQID',
      '../../etc/passwd: a photo?'
    );
    expect(file?.fileName).toBe('_.._etc_passwd_ a photo_.jpg');
    expect([...(file?.bytes ?? [])]).toEqual([1, 2, 3]);
  });

  it('uses a default name and refuses data that is not an image', () => {
    expect(
      imageFileFromDataUrl('data:image/png;base64,AQID', ' ')?.fileName
    ).toBe('image.png');
    expect(imageFileFromDataUrl('data:text/html;base64,AQID', 'x')).toBeNull();
    expect(imageFileFromDataUrl('https://example.com/a.png', 'x')).toBeNull();
  });
});

describe('agentImagesOf', () => {
  // A PNG of this size, with the bytes that Electron encodes.
  const pngOf = (width: number, height: number) =>
    nativeImage
      .createFromBitmap(Buffer.alloc(width * height * 4, 0x80), {
        width,
        height,
      })
      .toDataURL();
  const loaded = (dataUrl: string) => ({
    kind: 'loaded' as const,
    dataUrl,
    url: `${WORKSPACE}file-upload/F1/a.png`,
    external: false,
    seen: true,
  });
  const sizes = (dataUrl: string) =>
    agentImagesOf(loaded(dataUrl)).map(({ data, mimeType }) =>
      nativeImage.createFromDataURL(`data:${mimeType};base64,${data}`).getSize()
    );

  it('keeps a small image as it is', () => {
    const dataUrl = pngOf(960, 358);

    expect(agentImagesOf(loaded(dataUrl))).toEqual([
      { data: dataUrl.split(',')[1], mimeType: 'image/png' },
    ]);
  });

  it('scales a large image until its short edge fits', () => {
    expect(sizes(pngOf(3000, 3000))).toEqual([
      { width: MAX_TILE_EDGE, height: MAX_TILE_EDGE },
    ]);
  });

  it('cuts a long screenshot into overlapping parts at full size', () => {
    // 5000 px in 4 parts of 1250 px, each but the first with the 48 px before it.
    expect(sizes(pngOf(400, 5000))).toEqual([
      { width: 400, height: 1250 },
      { width: 400, height: 1298 },
      { width: 400, height: 1298 },
      { width: 400, height: 1298 },
    ]);
  });

  it('scales a wide image to its short edge, then cuts it', () => {
    // 3000 x 2000 scales to 2352 x 1568, then cuts in 2 parts.
    expect(sizes(pngOf(3000, 2000))).toEqual([
      { width: 1176, height: MAX_TILE_EDGE },
      { width: 1224, height: MAX_TILE_EDGE },
    ]);
  });

  it('says why the agent cannot look at an image', () => {
    expect(() =>
      agentImagesOf(
        loaded(
          `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64')}`
        )
      )
    ).toThrow('The agent cannot look at image/svg+xml images.');
    expect(() =>
      agentImagesOf({ kind: 'failed', url: 'x', reason: 'http-404' })
    ).toThrow('The image did not load (http-404).');
    expect(() =>
      agentImagesOf({
        kind: 'ask',
        url: 'https://cdn.example.org/x.png',
        seen: false,
      })
    ).toThrow('The agent can look only at images of this workspace.');
  });
});
