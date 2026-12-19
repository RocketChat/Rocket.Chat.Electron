import { act, renderHook } from '@testing-library/react';
import type { KeyboardEvent } from 'react';

import { invoke } from '../../../ipc/renderer';
import { findMentionTrigger, useMentionPopup } from './MentionPopup';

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

describe('useMentionPopup', () => {
  it('opens again on a new @ at the place of a mention closed with Escape', () => {
    jest.mocked(invoke).mockResolvedValue([] as never);
    const { result, rerender } = renderHook(
      ({ text }) =>
        useMentionPopup({
          workspaceUrl: 'https://open.example.com',
          text,
          caret: text.length,
          onSelect: jest.fn(),
        }),
      { initialProps: { text: '@' } }
    );
    expect(result.current.trigger).not.toBeNull();

    act(() => {
      result.current.handleKeyDown({ key: 'Escape' } as KeyboardEvent);
    });
    expect(result.current.trigger).toBeNull();
    rerender({ text: '@je' });
    expect(result.current.trigger).toBeNull();

    // The message is sent or cleared, and the next one starts with @.
    rerender({ text: '' });
    rerender({ text: '@' });
    expect(result.current.trigger).toEqual({
      kind: 'user',
      term: '',
      start: 0,
    });
  });
});
