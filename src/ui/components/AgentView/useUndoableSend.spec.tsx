import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { Provider } from 'react-redux';
import { createStore } from 'redux';

import { rootReducer } from '../../../store/rootReducer';
import { useUndoableSend } from './useUndoableSend';

describe('useUndoableSend', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('keeps the first text when Send comes again during the undo time', () => {
    const send = jest.fn();
    const store = createStore(rootReducer);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <Provider store={store}>{children}</Provider>
    );
    const { result } = renderHook(() => useUndoableSend(send), { wrapper });

    act(() => result.current.start('first'));
    act(() => result.current.start('second'));
    act(() => {
      jest.advanceTimersByTime(5000);
    });

    expect(send.mock.calls).toEqual([['first']]);
  });
});
