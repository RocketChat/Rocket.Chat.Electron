import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Provider } from 'react-redux';
import { createStore } from 'redux';

import {
  AGENT_ACTIVITY_CHANGED,
  AGENT_SETTINGS_CHANGED,
} from '../../../agent/common';
import type { AgentQueuedPrompt } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import { rootReducer } from '../../../store/rootReducer';
import { useQueuedPrompts } from './useQueuedPrompts';

jest.mock('../../../ipc/renderer', () => ({ invoke: jest.fn() }));

const activityOf = (state: 'working' | 'unread') => ({
  type: AGENT_ACTIVITY_CHANGED,
  payload: { C1: { workspaceUrl: 'https://open.example', state } },
});

/** What the main process saved, by conversation. */
let saved: Record<string, AgentQueuedPrompt[]>;

const mockMain = () =>
  jest.mocked(invoke).mockImplementation((async (
    channel: string,
    conversationId: string,
    prompts: AgentQueuedPrompt[]
  ) => {
    if (channel === 'agent/get-queue') return saved[conversationId] ?? [];
    if (channel === 'agent/save-queue') saved[conversationId] = prompts;
    return { ok: true };
  }) as never);

const started = () =>
  jest
    .mocked(invoke)
    .mock.calls.filter(([channel]) => channel === 'agent/prompt')
    .map(([, , input]) => (input as { text: string }).text);

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

/** A view of the conversation C1; a new one stands for a reload or a new start. */
const openView = (store: ReturnType<typeof createStore>) => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Provider store={store as never}>{children}</Provider>
  );
  const view = renderHook(() => useQueuedPrompts('C1', jest.fn()), { wrapper });
  const texts = () => view.result.current.shown.map(({ input }) => input.text);
  return { ...view, texts };
};

beforeEach(() => {
  saved = {};
  jest.mocked(invoke).mockReset();
  mockMain();
});

describe('useQueuedPrompts', () => {
  it('starts each queued prompt once when two answers end in a row', async () => {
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

    expect(started()).toEqual(['first', 'second']);
  });

  it('keeps an edited prompt in its place and starts the others in their new order', async () => {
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
    expect(started()).toEqual(['c']);

    act(() => result.current.replace(a.id, { text: 'a2' } as never));
    act(() => result.current.setEditing(null));
    expect(result.current.shown.map(({ input }) => input.text)).toEqual([
      'a2',
      'b',
    ]);
    expect(result.current.shown[0].id).toBe(a.id);
  });

  it('forgets a pause once its queue is empty, so a later queue runs', async () => {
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
    expect(started()).toEqual(['new']);
  });

  describe('after a reload or a new start', () => {
    const queueTwoAndClose = async (store: ReturnType<typeof createStore>) => {
      store.dispatch(activityOf('working') as never);
      const view = openView(store);
      await settle();
      act(() => {
        view.result.current.add({ text: 'first' } as never);
        view.result.current.add({ text: 'second' } as never);
      });
      await settle();
      view.unmount();
    };

    it('shows the queued prompts in their order, and sends none until the user resumes', async () => {
      const store = createStore(rootReducer);
      await queueTwoAndClose(store as never);

      const view = openView(store as never);
      await settle();
      expect(view.texts()).toEqual(['first', 'second']);
      expect(view.result.current.isPaused).toBe(true);
      act(() => {
        store.dispatch(activityOf('unread'));
      });
      await settle();
      expect(started()).toEqual([]);

      act(() => view.result.current.resume());
      await settle();
      expect(started()).toEqual(['first']);
      expect(saved.C1.map(({ input }) => input.text)).toEqual(['second']);
    });

    it('keeps the new order and leaves out a removed prompt', async () => {
      const store = createStore(rootReducer);
      await queueTwoAndClose(store as never);
      const view = openView(store as never);
      await settle();
      act(() => view.result.current.add({ text: 'third' } as never));
      act(() => view.result.current.move(view.result.current.shown[2].id, -1));
      act(() => view.result.current.remove(view.result.current.shown[0].id));
      view.unmount();

      const next = openView(store as never);
      await settle();
      expect(next.texts()).toEqual(['third', 'second']);
    });

    it('keeps a prompt that the user queues before the saved ones load', async () => {
      const store = createStore(rootReducer);
      await queueTwoAndClose(store as never);
      const view = openView(store as never);
      act(() => view.result.current.add({ text: 'early' } as never));
      await settle();
      expect(view.texts()).toEqual(['first', 'second', 'early']);
      expect(saved.C1.map(({ input }) => input.text)).toEqual([
        'first',
        'second',
        'early',
      ]);
    });

    it('reads no saved prompts while "Send while the agent works" is off', async () => {
      const store = createStore(rootReducer);
      await queueTwoAndClose(store as never);
      store.dispatch({
        type: AGENT_SETTINGS_CHANGED,
        payload: { queueWhileWorking: false },
      } as never);
      const view = openView(store as never);
      await settle();
      expect(view.texts()).toEqual([]);
      expect(view.result.current.canQueue).toBe(false);

      // On again, they are back.
      act(() => {
        store.dispatch({
          type: AGENT_SETTINGS_CHANGED,
          payload: { queueWhileWorking: true },
        } as never);
      });
      await settle();
      expect(view.texts()).toEqual(['first', 'second']);
    });
  });

  it('holds a queue that another view saved, and does not save it again', async () => {
    const store = createStore(rootReducer);
    store.dispatch(activityOf('working'));
    const view = openView(store as never);
    await settle();
    act(() =>
      view.result.current.receive('C1', [
        { id: 'q1', input: { text: 'other' } as never },
      ])
    );
    act(() => {
      store.dispatch(activityOf('unread'));
    });
    await settle();
    expect(view.texts()).toEqual(['other']);
    expect(view.result.current.isPaused).toBe(true);
    expect(started()).toEqual([]);
    expect(saved).toEqual({});
  });

  it('keeps its own queue going when another view changes it', async () => {
    const store = createStore(rootReducer);
    store.dispatch(activityOf('working'));
    const view = openView(store as never);
    await settle();
    act(() => {
      view.result.current.add({ text: 'first' } as never);
      view.result.current.add({ text: 'second' } as never);
    });
    const [, second] = view.result.current.shown;
    act(() => view.result.current.receive('C1', [second]));
    expect(view.result.current.isPaused).toBe(false);
    act(() => {
      store.dispatch(activityOf('unread'));
    });
    await settle();
    expect(started()).toEqual(['second']);
  });

  it('keeps a pause of its own when another view changes the queue', async () => {
    const store = createStore(rootReducer);
    store.dispatch(activityOf('working'));
    const view = openView(store as never);
    await settle();
    act(() => {
      view.result.current.add({ text: 'first' } as never);
      view.result.current.add({ text: 'second' } as never);
    });
    act(() => view.result.current.pause());
    const [, second] = view.result.current.shown;
    act(() => view.result.current.receive('C1', [second]));
    expect(view.result.current.isPaused).toBe(true);
  });

  it('holds its queue for another view at once, and a later queue is not held', async () => {
    const store = createStore(rootReducer);
    store.dispatch(activityOf('working'));
    const view = openView(store as never);
    await settle();
    // Nothing waits here, so there is nothing to hold.
    act(() => view.result.current.hold('C1'));
    act(() => view.result.current.add({ text: 'first' } as never));
    expect(view.result.current.isPaused).toBe(false);

    // The answer can end before the hold renders.
    view.result.current.hold('C1');
    flushSync(() => store.dispatch(activityOf('unread')));
    await settle();
    expect(started()).toEqual([]);
    expect(view.result.current.isPaused).toBe(true);
  });

  it('gives the words of an error without the prefix of Electron', async () => {
    const refusal = new Error(
      "Error invoking remote method 'agent/save-queue': Error: offline"
    );
    jest.mocked(invoke).mockImplementation((async (channel: string) => {
      if (channel === 'agent/get-queue') return [];
      throw refusal;
    }) as never);
    const store = createStore(rootReducer);
    const onError = jest.fn();
    const { result } = renderHook(() => useQueuedPrompts('C1', onError), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <Provider store={store}>{children}</Provider>
      ),
    });
    await settle();
    // Saves the queue, then starts the prompt; both are refused.
    act(() => result.current.add({ text: 'a' } as never));
    act(() => result.current.sendNow(result.current.shown[0].id));
    await settle();
    // With an answer running, Send now asks for its stop first, which is refused too.
    act(() => {
      store.dispatch(activityOf('working'));
    });
    act(() => result.current.sendNow(result.current.shown[0].id));
    await settle();
    expect(onError.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(new Set(onError.mock.calls.map(([, message]) => message))).toEqual(
      new Set(['offline'])
    );
  });
});
