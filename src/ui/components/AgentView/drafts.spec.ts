import type { AgentMention } from '../../../agent/common';
import {
  EMPTY_DRAFT,
  changeDraft,
  draftKey,
  loadDrafts,
  saveDrafts,
} from './drafts';

const mention: AgentMention = { kind: 'user', id: 'u1', username: 'jean' };

describe('draftKey', () => {
  it('keys a conversation by its id and a new one by its workspace and user', () => {
    expect(draftKey('c1', 'https://a.example.com', 'u1')).toBe('c1');
    expect(draftKey(null, 'https://a.example.com', 'u1')).not.toBe(
      draftKey(null, 'https://b.example.com', 'u1')
    );
    expect(draftKey(null, 'https://a.example.com', 'u1')).not.toBe(
      draftKey(null, 'https://a.example.com', 'u2')
    );
  });

  it('has no key for a new conversation while the user is unknown', () => {
    expect(draftKey(null, 'https://a.example.com', null)).toBeNull();
  });
});

describe('changeDraft', () => {
  it('changes one draft and keeps the others', () => {
    const drafts = changeDraft({}, 'c1', { text: 'first' });
    const next = changeDraft(drafts, 'c2', (draft) => ({
      links: [...draft.links, 'https://a.example.com/x'],
    }));
    expect(next.c1.text).toBe('first');
    expect(next.c2).toEqual({
      ...EMPTY_DRAFT,
      links: ['https://a.example.com/x'],
    });
  });

  it('removes a draft that is left empty', () => {
    const drafts = changeDraft({}, 'c1', { text: 'sent', mentions: [mention] });
    expect(changeDraft(drafts, 'c1', EMPTY_DRAFT)).toEqual({});
  });
});

describe('saveDrafts and loadDrafts', () => {
  beforeEach(() => localStorage.clear());

  it('keeps text, links, quote and mentions, but not images', () => {
    saveDrafts({
      c1: {
        text: 'ask @jean',
        links: ['https://a.example.com/x'],
        quote: 'a line',
        images: ['data:image/png;base64,AAAA'],
        mentions: [mention],
      },
      c2: { ...EMPTY_DRAFT, images: ['data:image/png;base64,AAAA'] },
    });
    expect(loadDrafts()).toEqual({
      c1: {
        text: 'ask @jean',
        links: ['https://a.example.com/x'],
        quote: 'a line',
        images: [],
        mentions: [mention],
      },
    });
  });

  it('starts with no drafts when the storage is unreadable or full', () => {
    localStorage.setItem('agent-drafts', '{not json');
    expect(loadDrafts()).toEqual({});
    const setItem = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('QuotaExceededError');
      });
    expect(() =>
      saveDrafts({ c1: { ...EMPTY_DRAFT, text: 'x' } })
    ).not.toThrow();
    setItem.mockRestore();
  });
});
