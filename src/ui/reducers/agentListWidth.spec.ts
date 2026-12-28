import { APP_SETTINGS_LOADED } from '../../app/actions';
import { AGENT_LIST_RESIZED } from '../actions';
import { agentListWidth, DEFAULT_AGENT_LIST_WIDTH } from './agentListWidth';

describe('agentListWidth', () => {
  it('keeps the width the user dragged, and restores it at launch', () => {
    expect(
      agentListWidth(undefined, { type: AGENT_LIST_RESIZED, payload: 360 })
    ).toBe(360);
    expect(
      agentListWidth(DEFAULT_AGENT_LIST_WIDTH, {
        type: APP_SETTINGS_LOADED,
        payload: { agentListWidth: 420 },
      } as any)
    ).toBe(420);
  });

  it('keeps the default for a profile without a width, and ignores a width that is not a number', () => {
    expect(
      agentListWidth(undefined, {
        type: APP_SETTINGS_LOADED,
        payload: {},
      } as any)
    ).toBe(DEFAULT_AGENT_LIST_WIDTH);
    expect(
      agentListWidth(320, { type: AGENT_LIST_RESIZED, payload: Number.NaN })
    ).toBe(320);
  });
});
