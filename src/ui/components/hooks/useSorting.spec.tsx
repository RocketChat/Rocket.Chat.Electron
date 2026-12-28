import { act, renderHook } from '@testing-library/react';
import type { DragEvent } from 'react';

import type { Server } from '../../../servers/common';
import {
  SIDE_BAR_SERVERS_SORTED,
  SIDE_BAR_SERVER_SELECTED,
} from '../../actions';
import { useSorting } from './useSorting';

const mockDispatch = jest.fn();

jest.mock('react-redux', () => ({
  useDispatch: () => mockDispatch,
}));

const createDataTransfer = (initialTypes: string[] = []) => {
  const types = [...initialTypes];
  const data = new Map<string, string>();

  return {
    dropEffect: 'none',
    effectAllowed: 'uninitialized',
    types,
    setData: (format: string, value: string) => {
      data.set(format, value);
      if (!types.includes(format)) {
        types.push(format);
      }
    },
    getData: (format: string) => data.get(format) ?? '',
  };
};

const createDragEvent = (
  dataTransfer = createDataTransfer()
): { event: DragEvent; preventDefault: jest.Mock } => {
  const preventDefault = jest.fn();
  const event = {
    dataTransfer,
    preventDefault,
  } as unknown as DragEvent;

  return { event, preventDefault };
};

describe('useSorting', () => {
  const servers: Server[] = [
    { url: 'https://a.example/', title: 'A' },
    { url: 'https://b.example/', title: 'B' },
  ];

  beforeEach(() => {
    mockDispatch.mockClear();
  });

  it('reorders servers and dispatches sorting when Chromium attaches internal drag types', () => {
    const { result } = renderHook(() => useSorting(servers));
    const dataTransfer = createDataTransfer();

    act(() => {
      result.current.handleDragStart('https://a.example/')(
        createDragEvent(dataTransfer).event
      );
    });

    // Simulate Chromium inserting its internal drag type after dragstart.
    dataTransfer.types.push('chromium/x-drag-id');

    act(() => {
      result.current.handleDragEnter('https://b.example/')(
        createDragEvent(dataTransfer).event
      );
    });

    expect(result.current.sortedServers.map((s) => s.url)).toEqual([
      'https://b.example/',
      'https://a.example/',
    ]);

    act(() => {
      result.current.handleDrop('https://b.example/')(
        createDragEvent(dataTransfer).event
      );
    });

    expect(mockDispatch).toHaveBeenCalledWith({
      type: SIDE_BAR_SERVERS_SORTED,
      payload: ['https://b.example/', 'https://a.example/'],
    });
    expect(mockDispatch).toHaveBeenCalledWith({
      type: SIDE_BAR_SERVER_SELECTED,
      payload: 'https://a.example/',
    });
  });

  it('ignores external drags that do not carry the workspace tab drag type', () => {
    const { result } = renderHook(() => useSorting(servers));
    const externalTransfer = createDataTransfer(['Files']);
    const enter = createDragEvent(externalTransfer);
    const drop = createDragEvent(externalTransfer);

    act(() => {
      result.current.handleDragEnter('https://b.example/')(enter.event);
      result.current.handleDrop('https://b.example/')(drop.event);
    });

    expect(enter.preventDefault).toHaveBeenCalled();
    expect(drop.preventDefault).toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(result.current.sortedServers.map((s) => s.url)).toEqual([
      'https://a.example/',
      'https://b.example/',
    ]);
  });

  it('resets temporary order on dragend if dropped outside the tab bar', () => {
    const { result } = renderHook(() => useSorting(servers));
    const dataTransfer = createDataTransfer();

    act(() => {
      result.current.handleDragStart('https://a.example/')(
        createDragEvent(dataTransfer).event
      );
    });

    act(() => {
      result.current.handleDragEnter('https://b.example/')(
        createDragEvent(dataTransfer).event
      );
    });

    expect(result.current.sortedServers.map((s) => s.url)).toEqual([
      'https://b.example/',
      'https://a.example/',
    ]);

    act(() => {
      result.current.handleDragEnd(createDragEvent(dataTransfer).event);
    });

    expect(result.current.draggedServerUrl).toBeNull();
    expect(result.current.sortedServers.map((s) => s.url)).toEqual([
      'https://a.example/',
      'https://b.example/',
    ]);
  });
});
