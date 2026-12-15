import { isSilent } from './isSilent';

describe('isSilent', () => {
  it('treats an empty or near-zero clip as silent', () => {
    expect(isSilent(new Float32Array(0))).toBe(true);
    expect(isSilent(new Float32Array(16_000).fill(0.001))).toBe(true);
  });

  it('treats a clip with one loud sample as speech', () => {
    const pcm = new Float32Array(16_000);
    pcm[8_000] = -0.3;
    expect(isSilent(pcm)).toBe(false);
  });
});
