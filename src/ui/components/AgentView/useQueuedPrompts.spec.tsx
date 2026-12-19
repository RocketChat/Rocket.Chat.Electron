import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Provider } from 'react-redux';
import { createStore } from 'redux';

import { AGENT_ACTIVITY_CHANGED } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import { rootReducer } from '../../../store/rootReducer';
import { useQueuedPrompts } from './useQueuedPrompts';

jest.mock('../../../ipc/renderer', () => ({ invoke: jest.fn() }));

const activityOf = (state: 'working' | 'unread') => ({
  type: AGENT_ACTIVITY_CHANGED,
  payload: { C1: { workspaceUrl: 'https://open.example', state } },
});

describe('useQueuedPrompts', () => {
  it('starts each queued prompt once when two answers end in a row', async () => {
    jest.mocked(invoke).mockResolvedValue({ ok: true } as never);
    const store = createStore(rootReducer);
    store.dispatch(activityOf('working'));
    const wrapper = ({ children }: { children: ReactNode }) => (
      <Provider store={store}>{children}</Provider>
    );
    const { result } = renderHook(() => useQueuedPrompts('C1', jest.fn()), {
      wrapper,
    });
    act(() => {
      result.current.add({ text: 'first' } as never);
      result.current.add({ text: 'second' } as never);
    });

    // Store updates render at once; the queue's own update waits for a later task.
    // Each answer end renders and runs its effect at once, as a store update can.
    flushSync(() => store.dispatch(activityOf('unread')));
    flushSync(() => store.dispatch(activityOf('working')));
    flushSync(() => store.dispatch(activityOf('unread')));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const started = jest
      .mocked(invoke)
      .mock.calls.map(([, , input]) => (input as { text: string }).text);
    expect(started).toEqual(['first', 'second']);
  });

  it('keeps an edited prompt in its place and starts the others in their new order', async () => {
    jest
      .mocked(invoke)
      .mockReset()
      .mockResolvedValue({ ok: true } as never);
    const store = createStore(rootReducer);
    store.dispatch(activityOf('working'));
    const wrapper = ({ children }: { children: ReactNode }) => (
      <Provider store={store}>{children}</Provider>
    );
    const { result } = renderHook(() => useQueuedPrompts('C1', jest.fn()), {
      wrapper,
    });
    act(() => {
      result.current.add({ text: 'a' } as never);
      result.current.add({ text: 'b' } as never);
      result.current.add({ text: 'c' } as never);
    });
    const [a, , c] = result.current.shown;
    act(() => result.current.move(c.id, -1));
    act(() => result.current.move(a.id, -1));
    expect(result.current.shown.map(({ input }) => input.text)).toEqual([
      'a',
      'c',
      'b',
    ]);

    act(() => result.current.setEditing(a.id));
    flushSync(() => store.dispatch(activityOf('unread')));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(jest.mocked(invoke).mock.calls.map(([, , input]) => input)).toEqual([
      { text: 'c' },
    ]);

    act(() => result.current.replace(a.id, { text: 'a2' } as never));
    act(() => result.current.setEditing(null));
    expect(result.current.shown.map(({ input }) => input.text)).toEqual([
      'a2',
      'b',
    ]);
    expect(result.current.shown[0].id).toBe(a.id);
  });

  it('forgets a pause once its queue is empty, so a later queue runs', async () => {
    jest
      .mocked(invoke)
      .mockReset()
      .mockResolvedValue({ ok: true } as never);
    const store = createStore(rootReducer);
    store.dispatch(activityOf('working'));
    const wrapper = ({ children }: { children: ReactNode }) => (
      <Provider store={store}>{children}</Provider>
    );
    const { result } = renderHook(() => useQueuedPrompts('C1', jest.fn()), {
      wrapper,
    });
    act(() => result.current.add({ text: 'old' } as never));
    act(() => result.current.pause());
    expect(result.current.isPaused).toBe(true);
    flushSync(() => store.dispatch(activityOf('unread')));
    act(() => result.current.remove(result.current.shown[0].id));
    expect(result.current.isPaused).toBe(false);

    flushSync(() => store.dispatch(activityOf('working')));
    act(() => result.current.add({ text: 'new' } as never));
    flushSync(() => store.dispatch(activityOf('unread')));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(jest.mocked(invoke).mock.calls.map(([, , input]) => input)).toEqual([
      { text: 'new' },
    ]);
  });
});
