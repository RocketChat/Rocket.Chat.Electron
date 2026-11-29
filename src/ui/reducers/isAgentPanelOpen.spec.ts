import {
  AGENT_VIEW_OPEN_IN_WINDOW_CLICKED,
  AGENT_VIEW_SHOW_IN_MAIN_WINDOW_REQUESTED,
  MENU_BAR_TOGGLE_IS_DEVELOPER_MODE_ENABLED_CLICKED,
  SIDE_BAR_AGENT_BUTTON_CLICKED,
} from '../actions';
import { isAgentPanelOpen } from './isAgentPanelOpen';

describe('isAgentPanelOpen', () => {
  it('starts closed and toggles with the agent button', () => {
    const opened = isAgentPanelOpen(undefined, {
      type: SIDE_BAR_AGENT_BUTTON_CLICKED,
    } as any);
    expect(opened).toBe(true);
    expect(
      isAgentPanelOpen(opened, { type: SIDE_BAR_AGENT_BUTTON_CLICKED } as any)
    ).toBe(false);
  });

  it('opens for a hand-off and closes when the agent moves to its window', () => {
    expect(
      isAgentPanelOpen(false, {
        type: AGENT_VIEW_SHOW_IN_MAIN_WINDOW_REQUESTED,
      } as any)
    ).toBe(true);
    expect(
      isAgentPanelOpen(true, {
        type: AGENT_VIEW_OPEN_IN_WINDOW_CLICKED,
        payload: null,
      })
    ).toBe(false);
  });

  it('closes when Developer Mode turns off, and stays closed when it turns on', () => {
    expect(
      isAgentPanelOpen(true, {
        type: MENU_BAR_TOGGLE_IS_DEVELOPER_MODE_ENABLED_CLICKED,
        payload: false,
      })
    ).toBe(false);
    expect(
      isAgentPanelOpen(false, {
        type: MENU_BAR_TOGGLE_IS_DEVELOPER_MODE_ENABLED_CLICKED,
        payload: true,
      })
    ).toBe(false);
  });
});
