import {
  getBuildChannel,
  parsePullRequestChannel,
  pullRequestChannel,
  UPDATE_CHANNELS,
} from '../common';

describe('updates/common', () => {
  it('exports ordered update channels', () => {
    expect(UPDATE_CHANNELS).toEqual(['latest', 'beta', 'alpha']);
  });

  it.each([
    ['pr-3700', 3700],
    [pullRequestChannel(12), 12],
    ['latest', null],
    ['pr-0', null],
    ['pr-', null],
    ['pr-37x', null],
    ['pr-1234567890', null],
  ])('reads %s as pull request %s', (channel, expected) => {
    expect(parsePullRequestChannel(channel)).toBe(expected);
  });

  it.each([
    ['4.19.5', 'latest'],
    ['4.20.0-alpha.3', 'alpha'],
    ['4.20.0-beta.1', 'beta'],
    ['4.19.0-pr.3700.2190', 'pr-3700'],
    ['4.20.0-alpha.2.pr.3700.812', 'pr-3700'],
  ])('builds %s for the %s channel', (version, expected) => {
    expect(getBuildChannel(version)).toBe(expected);
  });
});
