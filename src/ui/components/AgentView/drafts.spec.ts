import type { AgentMention } from '../../../agent/common';
import {
  EMPTY_DRAFT,
  changeDraft,
  draftToSave,
  withSavedDraft,
} from './drafts';

const mention: AgentMention = { kind: 'user', id: 'u1', username: 'jean' };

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

describe('draftToSave', () => {
  it('keeps text, links, quote and mentions, but not images', () => {
    const images = ['data:image/png;base64,AAAA'];
    const kept = {
      text: 'ask @jean',
      links: ['https://a.example.com/x'],
      quote: 'a line',
      mentions: [mention],
    };
    expect(draftToSave({ ...kept, images })).toEqual(kept);
    expect(draftToSave({ ...EMPTY_DRAFT, images })).toBeNull();
  });
});

describe('withSavedDraft', () => {
  it('puts what the user added during the load after the saved draft', () => {
    const saved = {
      text: 'before',
      links: ['l1'],
      quote: 'old',
      mentions: [mention],
    };
    expect(
      withSavedDraft({ ...EMPTY_DRAFT, text: 'after', links: ['l2'] }, saved)
    ).toEqual({
      text: 'before\nafter',
      links: ['l1', 'l2'],
      quote: 'old',
      mentions: [mention],
    });
  });
});
