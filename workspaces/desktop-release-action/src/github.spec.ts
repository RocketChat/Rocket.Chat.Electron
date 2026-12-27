import { parse } from 'semver';
import type { SemVer } from 'semver';

import {
  getTaggedRelease,
  hasNewerStableRelease,
  overrideAsset,
} from './github';

const mockRequest = jest.fn();
const mockReleases: unknown[] = [];
const mockChangelog = jest.fn();

jest.mock('@actions/core', () => ({
  getInput: () => '',
  info: jest.fn(),
  warning: jest.fn(),
}));

jest.mock('@actions/github', () => ({
  context: { repo: { owner: 'owner', repo: 'repo' } },
  getOctokit: () => ({
    request: (...args: unknown[]) => mockRequest(...args),
    paginate: {
      iterator: async function* iterator() {
        yield { data: mockReleases };
      },
    },
  }),
}));

jest.mock('./shell', () => ({
  runAndBuffer: (...args: unknown[]) => mockChangelog(...args),
}));

const version = parse('4.19.4') as SemVer;

const existingRelease = (fields: { draft: boolean; body: string | null }) => ({
  id: 42,
  tag_name: '4.19.4',
  upload_url: 'https://uploads.example/releases/42/assets',
  ...fields,
});

beforeEach(() => {
  mockRequest.mockReset();
  mockRequest.mockResolvedValue({ data: { id: 42, draft: true } });
  mockChangelog.mockReset();
  mockChangelog.mockResolvedValue('# changelog\nnew notes\n');
  mockReleases.length = 0;
});

describe('getTaggedRelease', () => {
  it('does not change a published release', async () => {
    const published = existingRelease({ draft: false, body: 'final notes' });
    mockReleases.push(published);

    const release = await getTaggedRelease(version, 'sha');

    expect(release).toBe(published);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('keeps the notes of a draft', async () => {
    mockReleases.push(existingRelease({ draft: true, body: 'edited notes' }));

    await getTaggedRelease(version, 'sha');

    expect(mockRequest).toHaveBeenCalledTimes(1);
    const [route, params] = mockRequest.mock.calls[0];
    expect(route).toBe('PATCH /repos/{owner}/{repo}/releases/{release_id}');
    expect(params).toMatchObject({ release_id: 42, draft: true });
    expect(params).not.toHaveProperty('body');
  });

  it('writes the changelog into a draft that has no notes', async () => {
    mockReleases.push(existingRelease({ draft: true, body: '' }));

    await getTaggedRelease(version, 'sha');

    expect(mockRequest.mock.calls[0][1]).toMatchObject({ body: 'new notes' });
  });

  it('creates a draft when no release exists', async () => {
    await getTaggedRelease(version, 'sha');

    expect(mockRequest).toHaveBeenCalledWith(
      'POST /repos/{owner}/{repo}/releases',
      expect.objectContaining({ draft: true, body: 'new notes' })
    );
  });
});

describe('overrideAsset', () => {
  const data = Buffer.from('file');
  const assets = [{ id: 7, name: 'app.dmg' }];

  it('keeps an existing asset of a published release', async () => {
    const release = existingRelease({ draft: false, body: 'notes' });

    const uploaded = await overrideAsset(release, assets, 'app.dmg', 4, data);

    expect(uploaded).toBe(false);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('uploads a missing asset to a published release', async () => {
    const release = existingRelease({ draft: false, body: 'notes' });

    const uploaded = await overrideAsset(release, assets, 'app.pkg', 4, data);

    expect(uploaded).toBe(true);
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(mockRequest.mock.calls[0][0]).toMatchObject({
      method: 'POST',
      name: 'app.pkg',
    });
  });

  it('replaces an existing asset of a draft', async () => {
    const release = existingRelease({ draft: true, body: 'notes' });

    const uploaded = await overrideAsset(release, assets, 'app.dmg', 4, data);

    expect(uploaded).toBe(true);
    expect(mockRequest.mock.calls[0][0]).toBe(
      'DELETE /repos/{owner}/{repo}/releases/assets/{asset_id}'
    );
    expect(mockRequest.mock.calls[1][0]).toMatchObject({ method: 'POST' });
  });
});

describe('hasNewerStableRelease', () => {
  it.each([
    ['4.18.6', true],
    ['4.19.4', false],
    ['4.19.5', false],
    ['4.20.0-alpha.1', false],
  ])(
    'compares %s with the published stable releases: %s',
    async (tag, newer) => {
      const published = { draft: false, prerelease: false };
      mockReleases.push(
        { ...published, tag_name: 'snapshot-abc' },
        { ...published, tag_name: '4.20.0-alpha.2', prerelease: true },
        { ...published, tag_name: '4.20.0', draft: true },
        { ...published, tag_name: '4.19.4' }
      );

      expect(await hasNewerStableRelease(parse(tag) as SemVer)).toBe(newer);
    }
  );
});
