import { parse } from 'semver';
import type { SemVer } from 'semver';

import { getSnapChannels, uploadSnap } from './linux';

const mockRun = jest.fn();
const mockStore = jest.fn();
const mockWarning = jest.fn();

jest.mock('@actions/core', () => ({
  group: (_name: string, fn: () => unknown) => fn(),
  warning: (...args: unknown[]) => mockWarning(...args),
}));

jest.mock('./shell', () => ({
  run: (...args: unknown[]) => mockRun(...args),
  runAndBuffer: (...args: unknown[]) => mockStore(...args),
}));

const inStore = (versions: Record<string, string>) =>
  mockStore.mockResolvedValue(
    JSON.stringify({
      'channel-map': Object.entries(versions).map(([name, version]) => ({
        channel: { name },
        version,
      })),
    })
  );

const channelsOf = (tag: string, replaceSameVersion = true) =>
  getSnapChannels(parse(tag) as SemVer, { replaceSameVersion });

beforeEach(() => {
  mockRun.mockReset();
  mockWarning.mockReset();
});

describe('getSnapChannels', () => {
  it.each([
    ['4.20.0', ['edge', 'beta', 'candidate', 'stable']],
    ['4.20.0-candidate.1', ['edge', 'beta', 'candidate']],
    ['4.20.0-rc.1', ['edge', 'beta', 'candidate']],
    ['4.20.0-beta.1', ['edge', 'beta']],
    ['4.20.0-alpha.1', ['edge']],
    ['4.20.0-stable.1', ['edge']],
  ])('releases %s to %j', async (tag, channels) => {
    inStore({ stable: '4.19.5', edge: '4.19.5' });

    expect(await channelsOf(tag)).toEqual(channels);
  });

  it('leaves out a channel that has a newer version', async () => {
    inStore({
      stable: '4.20.0',
      candidate: '4.20.0',
      beta: '4.21.0-beta.1',
      edge: '4.21.0-beta.1',
    });

    expect(await channelsOf('4.20.1')).toEqual(['candidate', 'stable']);
    expect(await channelsOf('4.19.6')).toEqual([]);
  });

  it('compares an empty channel with the more stable one that it serves', async () => {
    inStore({ stable: '4.20.2' });

    expect(await channelsOf('4.20.1')).toEqual([]);
    expect(await channelsOf('4.20.3')).toEqual([
      'edge',
      'beta',
      'candidate',
      'stable',
    ]);
  });

  it('replaces the same version only when asked', async () => {
    inStore({ stable: '4.19.5', edge: '4.20.0' });

    expect(await channelsOf('4.20.0', true)).toContain('edge');
    expect(await channelsOf('4.20.0', false)).toEqual([
      'beta',
      'candidate',
      'stable',
    ]);
  });
});

describe('uploadSnap', () => {
  it('names all channels in one upload', async () => {
    await uploadSnap('dist/app.snap', ['edge', 'beta']);

    expect(mockRun.mock.calls).toEqual([
      ['snapcraft upload --release=edge,beta "dist/app.snap"'],
    ]);
  });

  it('uploads nothing without a channel', async () => {
    await uploadSnap('dist/app.snap', []);

    expect(mockRun).not.toHaveBeenCalled();
    expect(mockWarning).toHaveBeenCalledTimes(1);
  });
});
