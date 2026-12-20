import { evaluateBundleVersion, parseBundleVersion } from './bundleVersion.lib';

describe('parseBundleVersion', () => {
  it('reads a digit string as an integer', () => {
    expect(parseBundleVersion('261203')).toBe(261203);
  });

  it('reads a number', () => {
    expect(parseBundleVersion(261203)).toBe(261203);
  });

  it('rejects a value with a dot, a letter or a sign', () => {
    expect(parseBundleVersion('4.20.0')).toBeNull();
    expect(parseBundleVersion('26120a')).toBeNull();
    expect(parseBundleVersion('-1')).toBeNull();
  });

  it('rejects a missing value', () => {
    expect(parseBundleVersion(undefined)).toBeNull();
    expect(parseBundleVersion('')).toBeNull();
  });
});

describe('evaluateBundleVersion', () => {
  const shipped = [
    { tag: '4.19.4', bundleVersion: 261103 },
    { tag: '4.20.0', bundleVersion: 261203 },
    { tag: '4.20.0-alpha.2', bundleVersion: 261202 },
  ];

  it('allows HEAD above the largest shipped value', () => {
    const result = evaluateBundleVersion({
      headBundleVersion: 261204,
      shipped,
    });
    expect(result.ok).toBe(true);
    expect(result.warning).toBeUndefined();
    expect(result.largest?.tag).toBe('4.20.0');
  });

  it('rejects HEAD equal to the largest shipped value', () => {
    const result = evaluateBundleVersion({
      headBundleVersion: 261203,
      shipped,
    });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/HEAD is 261203/);
    expect(result.error).toMatch(
      /largest shipped value 261203 \(tag 4\.20\.0\)/
    );
    expect(result.error).toMatch(/Raise mac\.bundleVersion/);
    expect(result.error).toMatch(/above 261203/);
    expect(result.error).toMatch(/docs\/build-and-packaging\.md/);
  });

  it('rejects the live case: HEAD 261014 against 4.19.4 at 261103', () => {
    const result = evaluateBundleVersion({
      headBundleVersion: 261014,
      shipped: [{ tag: '4.19.4', bundleVersion: 261103 }],
    });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/HEAD is 261014/);
    expect(result.error).toMatch(/261103 \(tag 4\.19\.4\)/);
  });

  it('compares integers, so 261100 is above 26109', () => {
    const result = evaluateBundleVersion({
      headBundleVersion: 261100,
      shipped: [{ tag: '4.18.3', bundleVersion: 26109 }],
    });
    expect(result.ok).toBe(true);
  });

  it('force turns the failure into a warning', () => {
    const result = evaluateBundleVersion({
      headBundleVersion: 261203,
      shipped,
      force: true,
    });
    expect(result.ok).toBe(true);
    expect(result.warning).toMatch(/not greater than the largest shipped/);
  });

  it('allows any HEAD value when nothing has shipped', () => {
    const result = evaluateBundleVersion({
      headBundleVersion: 1,
      shipped: [],
    });
    expect(result.ok).toBe(true);
    expect(result.largest).toBeNull();
  });

  it('rejects a HEAD without an integer value', () => {
    const result = evaluateBundleVersion({
      headBundleVersion: null,
      shipped,
    });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/missing or is not an integer at HEAD/);
  });
});
