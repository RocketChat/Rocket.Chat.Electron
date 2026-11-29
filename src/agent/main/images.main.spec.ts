import {
  imageFileFromDataUrl,
  MAX_IMAGE_BYTES,
  resolveAgentImage,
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

    await expect(resolve('/endless.png', fetchImpl)).resolves.toMatchObject({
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

    await expect(resolve('/page', fetchImpl)).resolves.toMatchObject({
      kind: 'failed',
      reason: 'not-an-image',
    });
    await expect(resolve('/big.png', fetchImpl)).resolves.toMatchObject({
      kind: 'failed',
      reason: 'too-large',
    });
    await expect(
      resolve('file:///etc/passwd', fetchImpl, { approved: true })
    ).resolves.toMatchObject({ kind: 'failed', reason: 'invalid-url' });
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
