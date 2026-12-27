import { parse } from 'semver';
import type { SemVer } from 'semver';

import { getSnapLevel, uploadSnap } from './linux';

const mockRun = jest.fn();

jest.mock('@actions/core', () => ({
  group: (_name: string, fn: () => unknown) => fn(),
}));

jest.mock('./shell', () => ({
  run: (...args: unknown[]) => mockRun(...args),
}));

describe('snap upload', () => {
  beforeEach(() => {
    mockRun.mockReset();
  });

  it.each([
    ['4.20.0', 'edge,beta,candidate,stable'],
    ['4.20.0-candidate.1', 'edge,beta,candidate'],
    ['4.20.0-beta.1', 'edge,beta'],
    ['4.20.0-alpha.1', 'edge'],
    ['4.20.0-fix.1', 'edge'],
  ])('releases %s to %s in one upload', async (tag, channels) => {
    await uploadSnap('dist/app.snap', getSnapLevel(parse(tag) as SemVer));

    expect(mockRun.mock.calls).toEqual([
      [`snapcraft upload --release=${channels} "dist/app.snap"`],
    ]);
  });
});
