import type { DragEvent } from 'react';
import { useState } from 'react';
import { useDispatch } from 'react-redux';
import type { Dispatch } from 'redux';

import type { Server } from '../../../servers/common';
import type { RootAction } from '../../../store/actions';
import {
  SIDE_BAR_SERVERS_SORTED,
  SIDE_BAR_SERVER_SELECTED,
} from '../../actions';

// Chromium attaches internal drag types (e.g. "chromium/x-drag-id") even when
// no payload is set, so identify tab drags explicitly instead of assuming types is empty.
const SERVER_DRAG_DATA_TYPE = 'application/x-rocketchat-server';

export const useSorting = <S extends Server>(
  servers: S[]
): {
  sortedServers: S[];
  draggedServerUrl: string | null;
  handleDragStart: (url: string) => (event: DragEvent) => void;
  handleDragEnd: (event: DragEvent) => void;
  handleDragEnter: (url: string) => (event: DragEvent) => void;
  handleDrop: (url: string) => (event: DragEvent) => void;
} => {
  const [draggedServerUrl, setDraggedServerUrl] = useState<string | null>(null);
  const [serversSorting, setServersSorting] = useState<string[] | null>(null);

  const handleDragStart = (url: string) => (event: DragEvent) => {
    event.dataTransfer.dropEffect = 'move';
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData(SERVER_DRAG_DATA_TYPE, url);
    setDraggedServerUrl(url);
  };

  const handleDragEnd = (): void => {
    setDraggedServerUrl(null);
    setServersSorting(null);
  };
  const handleDragEnter = (targetServerUrl: string) => (event: DragEvent) => {
    if (
      draggedServerUrl === null ||
      !event.dataTransfer.types.includes(SERVER_DRAG_DATA_TYPE)
    ) {
      event.preventDefault();
      return;
    }

    setServersSorting((serversSorting) => {
      const currentOrder = serversSorting ?? servers.map(({ url }) => url);

      if (targetServerUrl === draggedServerUrl) {
        return currentOrder;
      }

      return currentOrder.map((url) => {
        if (url === targetServerUrl) {
          return draggedServerUrl;
        }

        if (url === draggedServerUrl) {
          return targetServerUrl;
        }

        return url;
      });
    });
  };

  const dispatch = useDispatch<Dispatch<RootAction>>();

  const handleDrop = (url: string) => (event: DragEvent) => {
    event.preventDefault();

    if (event.dataTransfer.types.includes(SERVER_DRAG_DATA_TYPE)) {
      if (serversSorting) {
        dispatch({ type: SIDE_BAR_SERVERS_SORTED, payload: serversSorting });
      }
      dispatch({
        type: SIDE_BAR_SERVER_SELECTED,
        payload: draggedServerUrl ?? url,
      });
    }
  };

  const sortedServers = serversSorting
    ? [...servers].sort(
        ({ url: a }, { url: b }) =>
          serversSorting.indexOf(a) - serversSorting.indexOf(b)
      )
    : servers;

  return {
    sortedServers,
    draggedServerUrl,
    handleDragStart,
    handleDragEnd,
    handleDragEnter,
    handleDrop,
  };
};
