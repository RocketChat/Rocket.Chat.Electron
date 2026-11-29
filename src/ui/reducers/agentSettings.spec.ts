import {
  AGENT_SETTINGS_CHANGED,
  DEFAULT_AGENT_SETTINGS,
} from '../../agent/common';
import { APP_SETTINGS_LOADED } from '../../app/actions';
import { agentSettings } from './agentSettings';

describe('agentSettings', () => {
  it('starts with every switch off', () => {
    expect(agentSettings(undefined, { type: 'other' } as any)).toEqual(
      DEFAULT_AGENT_SETTINGS
    );
  });

  it('changes only the setting the user changed', () => {
    expect(
      agentSettings(DEFAULT_AGENT_SETTINGS, {
        type: AGENT_SETTINGS_CHANGED,
        payload: { claudeCodeTools: true },
      })
    ).toEqual({ ...DEFAULT_AGENT_SETTINGS, claudeCodeTools: true });
  });

  it('restores the saved settings at launch, and keeps the defaults for a profile without them', () => {
    expect(
      agentSettings(DEFAULT_AGENT_SETTINGS, {
        type: APP_SETTINGS_LOADED,
        payload: { agentSettings: { workingFolder: '/project' } },
      } as any)
    ).toEqual({ ...DEFAULT_AGENT_SETTINGS, workingFolder: '/project' });
    expect(
      agentSettings(DEFAULT_AGENT_SETTINGS, {
        type: APP_SETTINGS_LOADED,
        payload: {},
      } as any)
    ).toEqual(DEFAULT_AGENT_SETTINGS);
  });
});
