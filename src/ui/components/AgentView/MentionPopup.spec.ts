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
