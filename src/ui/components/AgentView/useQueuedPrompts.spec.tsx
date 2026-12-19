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
});
