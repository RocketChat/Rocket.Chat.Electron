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

  it('saves the starter prompts, and forgets them on Restore defaults', () => {
    const edited = agentSettings(DEFAULT_AGENT_SETTINGS, {
      type: AGENT_SETTINGS_CHANGED,
      payload: { starterPrompts: ['First', ''] },
    });
    expect(edited.starterPrompts).toEqual(['First', '']);
    const restored = agentSettings(edited, {
      type: AGENT_SETTINGS_CHANGED,
      payload: { starterPrompts: undefined },
    });
    expect(restored.starterPrompts).toBeUndefined();
    // The saved profile drops the absent value, so the next launch shows the defaults.
    expect(JSON.parse(JSON.stringify(restored))).not.toHaveProperty(
      'starterPrompts'
    );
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
