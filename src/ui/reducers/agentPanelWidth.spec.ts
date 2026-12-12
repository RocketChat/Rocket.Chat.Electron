import { APP_SETTINGS_LOADED } from '../../app/actions';
import { AGENT_PANEL_RESIZED } from '../actions';
import { agentPanelWidth, DEFAULT_AGENT_PANEL_WIDTH } from './agentPanelWidth';

describe('agentPanelWidth', () => {
  it('keeps the width the user dragged, and restores it at launch', () => {
    expect(
      agentPanelWidth(undefined, { type: AGENT_PANEL_RESIZED, payload: 520 })
    ).toBe(520);
    expect(
      agentPanelWidth(DEFAULT_AGENT_PANEL_WIDTH, {
        type: APP_SETTINGS_LOADED,
        payload: { agentPanelWidth: 500 },
      } as any)
    ).toBe(500);
  });

  it('keeps the default for a profile without a width, and ignores a width that is not a number', () => {
    expect(
      agentPanelWidth(undefined, {
        type: APP_SETTINGS_LOADED,
        payload: {},
      } as any)
    ).toBe(DEFAULT_AGENT_PANEL_WIDTH);
    expect(
      agentPanelWidth(480, { type: AGENT_PANEL_RESIZED, payload: Number.NaN })
    ).toBe(480);
  });
});
