import { AGENT_PANEL_EXPANDED_SET, SIDE_BAR_SERVER_SELECTED } from '../actions';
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

  it('fills the workspace area only while the agent is open in Developer Mode', () => {
    const state = {
      isDeveloperModeEnabled: true,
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
  });
});
