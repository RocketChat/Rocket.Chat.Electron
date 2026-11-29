import { newestModels } from './ConfigMenu';
import { shortTimeAgo } from './ConversationList';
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

describe('newestModels', () => {
  const option = (currentValue: string) => ({
    id: 'model',
    name: 'Model',
    category: 'model',
    currentValue,
    // The order claude-agent-acp 0.113 uses.
    options: [
      ['default', 'Default (recommended)'],
      ['opus', 'Opus 5.5'],
      ['claude-fable-5-2', 'Fable 5.2'],
      ['sonnet', 'Sonnet 5.5'],
      ['claude-fable-5-1', 'Fable 5.1'],
      ['claude-sonnet-5', 'Sonnet 5'],
      ['claude-opus-4-6', 'Opus 4.6'],
    ].map(([value, name]) => ({ value, name })),
  });

  it('keeps the newest model of each family', () => {
    expect(newestModels(option('opus')).map(({ value }) => value)).toEqual([
      'default',
      'opus',
      'claude-fable-5-2',
      'sonnet',
    ]);
  });

  it('keeps an older model while it is the current one', () => {
    expect(
      newestModels(option('claude-opus-4-6')).map(({ value }) => value)
    ).toContain('claude-opus-4-6');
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
