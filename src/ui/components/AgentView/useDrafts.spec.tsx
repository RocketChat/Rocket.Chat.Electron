import { act, renderHook } from '@testing-library/react';

import type { AgentDraft } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import { EMPTY_DRAFT, changeDraft } from './drafts';
import { useDrafts } from './useDrafts';

jest.mock('../../../ipc/renderer', () => ({ invoke: jest.fn() }));

const draft = (text: string): AgentDraft => ({
  text,
  links: [],
  quote: null,
  mentions: [],
});

/** What the main process has, by key. */
let saved: Record<string, AgentDraft | null>;
let isLoggedIn: boolean;
const saves = () =>
  jest
    .mocked(invoke)
    .mock.calls.filter(([channel]) => channel === 'agent/save-draft');

/** A view that shows the draft `key`; a new one stands for a new start. */
const openView = (key = 'c1') => {
  const { result, rerender, unmount } = renderHook(
    (props: { key: string; login: unknown }) =>
      useDrafts(props.key, props.login),
    { initialProps: { key, login: undefined as unknown } }
  );
  return {
    text: () => result.current.drafts[key]?.text ?? '',
    images: () => result.current.drafts[key]?.images ?? [],
    change: (change: Partial<typeof EMPTY_DRAFT>) =>
      act(async () =>
        result.current.setDrafts((current) => changeDraft(current, key, change))
      ),
    receive: (...args: Parameters<typeof result.current.receiveDraft>) =>
      result.current.receiveDraft(...args),
    show: (props: { key: string; login: unknown }) =>
      act(async () => rerender(props)),
    unmount,
  };
};

const settle = () => act(async () => undefined);

beforeEach(() => {
  saved = {};
  isLoggedIn = true;
  jest.mocked(invoke).mockReset();
  jest.mocked(invoke).mockImplementation((async (
    channel: string,
    key: string,
    value: AgentDraft | null
  ) => {
    if (channel === 'agent/get-draft') {
      if (!isLoggedIn) throw new Error('This draft belongs to another user.');
      return saved[key] ?? null;
    }
    saved[key] = value;
    return undefined;
  }) as never);
});

describe('useDrafts', () => {
  it('shows a draft with its quote again in a new start, and not one that was emptied', async () => {
    const view = openView();
    await settle();
    await view.change({ text: 'not sent', quote: 'a line' });
    view.unmount();

    const next = openView();
    await settle();
    expect(next.text()).toBe('not sent');
    expect(saved.c1?.quote).toBe('a line');
    // What only loaded is not saved again.
    expect(saves()).toHaveLength(1);

    await next.change(EMPTY_DRAFT);
    next.unmount();
    const last = openView();
    await settle();
    expect(last.text()).toBe('');
  });

  it('keeps the saved text when the user types before it loads', async () => {
    saved.c1 = draft('before');
    const view = openView();
    await view.change({ text: 'after' });
    await settle();
    expect(view.text()).toBe('before\nafter');
    expect(saved.c1).toEqual(draft('before\nafter'));
  });

  it('shows nothing until the login is known, and saves over nothing in the meantime', async () => {
    saved.c1 = draft('before');
    isLoggedIn = false;
    const view = openView();
    await settle();
    await view.change({ text: 'after' });
    expect(view.text()).toBe('after');
    expect(saves()).toHaveLength(0);

    isLoggedIn = true;
    await view.show({ key: 'c1', login: null });
    expect(view.text()).toBe('before\nafter');
    expect(saved.c1).toEqual(draft('before\nafter'));
  });

  it('does not bring back a draft that another view sent, and keeps its own images', async () => {
    saved.c1 = draft('shared');
    const view = openView();
    await settle();
    await view.change({ images: ['data:image/png;base64,A'] });

    saved.c1 = null;
    await act(async () => view.receive('c1', null));
    await view.show({ key: 'c2', login: null });
    await view.show({ key: 'c1', login: null });
    expect(view.text()).toBe('');
    expect(view.images()).toEqual(['data:image/png;base64,A']);
    expect(saves()).toHaveLength(0);
  });

  it('takes the change of another view that comes before its own load ends', async () => {
    saved.c1 = draft('old');
    const view = openView();
    act(() => view.receive('c1', draft('newer')));
    await settle();
    expect(view.text()).toBe('newer');
    expect(saves()).toHaveLength(0);
  });
});
