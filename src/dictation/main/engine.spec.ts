import { isDictationSupported } from './engine';

describe('isDictationSupported', () => {
  it.each([
    ['darwin', 'arm64', true],
    ['win32', 'x64', true],
    ['darwin', 'x64', false],
    ['win32', 'ia32', false],
    ['win32', 'arm64', false],
    ['linux', 'x64', false],
  ] as const)('%s-%s is %s', (platform, arch, expected) => {
    expect(isDictationSupported(platform, arch)).toBe(expected);
  });
});
