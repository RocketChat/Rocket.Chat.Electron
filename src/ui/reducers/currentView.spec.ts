import { APP_SETTINGS_LOADED } from '../../app/actions';
import {
  AGENT_VIEW_OPEN_IN_WINDOW_CLICKED,
  AGENT_VIEW_SHOW_IN_MAIN_WINDOW_REQUESTED,
  SIDE_BAR_AGENT_BUTTON_CLICKED,
} from '../actions';
import { currentView, withoutAgentView } from './currentView';

describe('currentView', () => {
  it('keeps the server selected when the agent panel opens or moves to its window', () => {
    for (const action of [
      { type: SIDE_BAR_AGENT_BUTTON_CLICKED },
      { type: AGENT_VIEW_SHOW_IN_MAIN_WINDOW_REQUESTED },
      { type: AGENT_VIEW_OPEN_IN_WINDOW_CLICKED, payload: null },
    ]) {
      expect(currentView({ url: 'https://a.example/' }, action as any)).toEqual(
        { url: 'https://a.example/' }
      );
    }
  });

  it('opens the first server for a profile saved on the old agent view', () => {
    expect(
      currentView('add-new-server', {
        type: APP_SETTINGS_LOADED,
        payload: {
          currentView: 'agent',
          servers: [
            { url: 'https://a.example/' },
            { url: 'https://b.example/' },
          ],
        },
      } as any)
    ).toEqual({ url: 'https://a.example/' });
    expect(
      currentView('add-new-server', {
        type: APP_SETTINGS_LOADED,
        payload: { currentView: 'agent', servers: [] },
      } as any)
    ).toBe('add-new-server');
  });

  it('still restores a server view at launch', () => {
    expect(
      currentView('add-new-server', {
        type: APP_SETTINGS_LOADED,
        payload: { currentView: { url: 'https://b.example/' } },
      } as any)
    ).toEqual({ url: 'https://b.example/' });
  });
});

describe('withoutAgentView', () => {
  it('persists the first server in place of the agent view', () => {
    expect(withoutAgentView('agent', [{ url: 'https://a.example/' }])).toEqual({
      url: 'https://a.example/',
    });
    expect(withoutAgentView('agent', [])).toBe('add-new-server');
    expect(withoutAgentView({ url: 'https://b.example/' }, [])).toEqual({
      url: 'https://b.example/',
    });
  });
});
