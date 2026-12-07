import { shortTimeAgo } from '../../utils/shortTimeAgo';
import { findMentionTrigger } from './MentionPopup';

jest.mock('../../../ipc/renderer', () => ({ invoke: jest.fn() }));

describe('findMentionTrigger', () => {
  const at = (text: string) => findMentionTrigger(text, text.length);

  it('opens on an @ or # that starts a word, up to the caret', () => {
    expect(at('@')).toEqual({ kind: 'user', term: '', start: 0 });
    expect(at('ask #rel')).toEqual({ kind: 'room', term: 'rel', start: 4 });
    expect(findMentionTrigger('@jean and', 5)).toEqual({
      kind: 'user',
      term: 'jean',
      start: 0,
    });
  });

  it('stays closed inside a word and after the mention ends', () => {
    expect(at('mail jean@example.com')).toBeNull();
    expect(at('issue#12')).toBeNull();
    expect(at('@jean ')).toBeNull();
  });
});

describe('shortTimeAgo', () => {
  const now = Date.UTC(2026, 10, 29, 12);
  const ago = (ms: number) => shortTimeAgo(now - ms, 'en', now);

  it('uses the largest whole unit, at least one minute', () => {
    expect(ago(10_000)).toBe('1m');
    expect(ago(5 * 60_000)).toBe('5m');
    expect(ago(90 * 60_000)).toBe('1h');
    expect(ago(3 * 86_400_000)).toBe('3d');
    expect(ago(15 * 86_400_000)).toBe('2w');
  });

  it('shows the date after five weeks', () => {
    expect(ago(40 * 86_400_000)).toBe('Oct 20');
  });
});
