import type { RootState } from '../../store/rootReducer';
import { WEBVIEW_ZOOM_LEVEL_CHANGED } from '../actions';
import { selectCurrentZoomLevel } from '../selectors';
import { zoomLevels } from './zoomLevels';

const changed = (url: string, zoomLevel: number) =>
  ({ type: WEBVIEW_ZOOM_LEVEL_CHANGED, payload: { url, zoomLevel } }) as const;

describe('zoomLevels reducer', () => {
  it('starts empty and ignores other actions', () => {
    expect(zoomLevels(undefined, { type: 'unknown' } as any)).toEqual({});
  });

  it('keeps one zoom level per workspace', () => {
    const state = zoomLevels(
      zoomLevels({}, changed('https://a.example/', 2)),
      changed('https://b.example/', -1)
    );

    expect(state).toEqual({
      'https://a.example/': 2,
      'https://b.example/': -1,
    });
  });

  it('returns the same state when the level does not change', () => {
    const state = { 'https://a.example/': 2 };

    expect(zoomLevels(state, changed('https://a.example/', 2))).toBe(state);
  });
});

describe('selectCurrentZoomLevel', () => {
  const zoomLevelsState = { 'https://a.example/': 2, 'https://b.example/': 0 };
  const select = (currentView: RootState['currentView']) =>
    selectCurrentZoomLevel({
      currentView,
      zoomLevels: zoomLevelsState,
    } as unknown as RootState);

  it('reads the zoom level of the active workspace', () => {
    expect(select({ url: 'https://a.example/' })).toBe(2);
    expect(select({ url: 'https://b.example/' })).toBe(0);
  });

  it('is undefined before the workspace reports and outside a workspace', () => {
    expect(select({ url: 'https://c.example/' })).toBeUndefined();
    expect(select('add-new-server')).toBeUndefined();
  });
});
