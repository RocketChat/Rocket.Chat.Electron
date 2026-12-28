import type { Reducer } from 'redux';

import type { Server } from '../../servers/common';
import type { ActionOf } from '../../store/actions';
import { WEBVIEW_ZOOM_LEVEL_CHANGED } from '../actions';

// Mirrors the zoom level that each workspace webview reports. Electron keeps
// the real value, so this state is not persisted.
export const zoomLevels: Reducer<
  Record<Server['url'], number>,
  ActionOf<typeof WEBVIEW_ZOOM_LEVEL_CHANGED>
> = (state = {}, action) => {
  switch (action.type) {
    case WEBVIEW_ZOOM_LEVEL_CHANGED: {
      const { url, zoomLevel } = action.payload;
      if (state[url] === zoomLevel) {
        return state;
      }
      return { ...state, [url]: zoomLevel };
    }

    default:
      return state;
  }
};
