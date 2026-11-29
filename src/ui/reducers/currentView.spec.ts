import { APP_SETTINGS_LOADED } from '../../app/actions';
import {
  AGENT_VIEW_OPEN_IN_WINDOW_CLICKED,
  AGENT_VIEW_SHOW_IN_MAIN_WINDOW_REQUESTED,
  SIDE_BAR_AGENT_BUTTON_CLICKED,
  SIDE_BAR_SERVER_SELECTED,
} from '../actions';
import { currentView, withoutAgentView } from './currentView';

describe('currentView', () => {
  it('shows the agent view from the sidebar button', () => {
    expect(
      currentView({ url: 'https://a.example/' }, {
        type: SIDE_BAR_AGENT_BUTTON_CLICKED,
      } as any)
    ).toBe('agent');
  });

  it('shows the agent view when it comes back from its window', () => {
    expect(
      currentView({ url: 'https://a.example/' }, {
        type: AGENT_VIEW_SHOW_IN_MAIN_WINDOW_REQUESTED,
      } as any)
    ).toBe('agent');
  });

  it('returns to the given server when the agent view opens in a window', () => {
    expect(
      currentView('agent', {
        type: AGENT_VIEW_OPEN_IN_WINDOW_CLICKED,
        payload: 'https://a.example/',
      })
    ).toEqual({ url: 'https://a.example/' });
  });

  it('falls back to the add-server view when there is no server to return to', () => {
    expect(
      currentView('agent', {
        type: AGENT_VIEW_OPEN_IN_WINDOW_CLICKED,
        payload: null,
      })
    ).toBe('add-new-server');
  });

  it('leaves the agent view when a server is selected', () => {
    expect(
      currentView('agent', {
        type: SIDE_BAR_SERVER_SELECTED,
        payload: 'https://b.example/',
      })
    ).toEqual({ url: 'https://b.example/' });
  });

  it('never restores the agent view at launch', () => {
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
