import { isE2EESearchSupported } from '../support';

describe('isE2EESearchSupported', () => {
  it.each([
    ['darwin', 'arm64'],
    ['win32', 'x64'],
    ['linux', 'x64'],
  ] as const)('supports %s %s', (platform, arch) => {
    expect(isE2EESearchSupported({ platform, arch, mas: false })).toBe(true);
  });

  it.each([
    ['darwin', 'x64'],
    ['win32', 'ia32'],
    ['win32', 'arm64'],
    ['linux', 'arm64'],
  ] as const)('does not support %s %s', (platform, arch) => {
    expect(isE2EESearchSupported({ platform, arch, mas: false })).toBe(false);
  });

  it('does not support the Mac App Store build', () => {
    expect(
      isE2EESearchSupported({ platform: 'darwin', arch: 'arm64', mas: true })
    ).toBe(false);
  });
});
