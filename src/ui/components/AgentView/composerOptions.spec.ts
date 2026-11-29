import { newestModels } from './ConfigMenu';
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
