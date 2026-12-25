import {
  AGENT_PANEL_EXPANDED_SET,
  MENU_BAR_ADD_NEW_SERVER_CLICKED,
  SIDE_BAR_SERVER_SELECTED,
  WEBVIEW_FOCUS_REQUESTED,
} from '../actions';
import {
  isAgentPanelExpanded,
  selectIsAgentFullView,
} from './isAgentPanelExpanded';

describe('isAgentPanelExpanded', () => {
  it('starts as a side panel and follows the expand button', () => {
    const expanded = isAgentPanelExpanded(undefined, {
      type: AGENT_PANEL_EXPANDED_SET,
      payload: true,
    });
    expect(expanded).toBe(true);
    expect(
      isAgentPanelExpanded(expanded, {
        type: AGENT_PANEL_EXPANDED_SET,
        payload: false,
      })
    ).toBe(false);
  });

  it('goes back to a side panel when the reader selects a workspace', () => {
    expect(
      isAgentPanelExpanded(true, {
        type: SIDE_BAR_SERVER_SELECTED,
        payload: 'https://a.example/',
      })
    ).toBe(false);
  });

  it('goes back to a side panel when a notification or the add-server page needs the workspace area', () => {
    expect(
      isAgentPanelExpanded(true, {
        type: WEBVIEW_FOCUS_REQUESTED,
        payload: { url: 'https://a.example/', view: 'server' },
      })
    ).toBe(false);
    expect(
      isAgentPanelExpanded(true, { type: MENU_BAR_ADD_NEW_SERVER_CLICKED })
    ).toBe(false);
  });

  it('fills the workspace area only while the agent is open in Developer Mode', () => {
    const state = {
      isDeveloperModeEnabled: true,
      isDeveloperModeEnabledOverride: null,
      isAgentPanelOpen: true,
      isAgentPanelExpanded: true,
    };
    expect(selectIsAgentFullView(state)).toBe(true);
    expect(selectIsAgentFullView({ ...state, isAgentPanelOpen: false })).toBe(
      false
    );
    expect(
      selectIsAgentFullView({ ...state, isDeveloperModeEnabled: false })
    ).toBe(false);
    // An administrator locked Developer Mode off after the user had turned it on.
    expect(
      selectIsAgentFullView({ ...state, isDeveloperModeEnabledOverride: false })
    ).toBe(false);
  });
});
