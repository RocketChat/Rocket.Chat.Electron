import {
  AGENT_SETTINGS_CHANGED,
  DEFAULT_AGENT_SETTINGS,
} from '../../agent/common';
import { APP_SETTINGS_LOADED } from '../../app/actions';
import { agentSettings } from './agentSettings';

describe('agentSettings', () => {
  it('starts with the default agents and the strictest access', () => {
    expect(agentSettings(undefined, { type: 'other' } as any)).toEqual(
      DEFAULT_AGENT_SETTINGS
    );
  });

  it('changes only the setting the user changed', () => {
    expect(
      agentSettings(DEFAULT_AGENT_SETTINGS, {
        type: AGENT_SETTINGS_CHANGED,
        payload: { defaultRuntimeMode: 'full-access' },
      })
    ).toEqual({ ...DEFAULT_AGENT_SETTINGS, defaultRuntimeMode: 'full-access' });
  });

  it('keeps the To-do list on for settings saved before it had a switch, and off once the user turned it off', () => {
    const load = (saved: object) =>
      agentSettings(undefined, {
        type: APP_SETTINGS_LOADED,
        payload: { agentSettings: saved },
      } as any);
    expect(load({ workingFolder: '/tmp' }).todosEnabled).toBe(true);
    expect(load({ todosEnabled: false }).todosEnabled).toBe(false);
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

  it('migrates the settings of a version that ran only one agent', () => {
    expect(
      agentSettings(DEFAULT_AGENT_SETTINGS, {
        type: APP_SETTINGS_LOADED,
        payload: {
          agentSettings: {
            workingFolder: '/project',
            claudeCodeTools: true,
            claudeAiConnectors: true,
          },
        },
      } as any)
    ).toEqual({ ...DEFAULT_AGENT_SETTINGS, workingFolder: '/project' });
  });

  it('completes each saved agent with its defaults', () => {
    const restored = agentSettings(DEFAULT_AGENT_SETTINGS, {
      type: APP_SETTINGS_LOADED,
      payload: {
        agentSettings: {
          workingFolder: '',
          providers: { codex: { binaryPath: '/opt/codex' } },
          defaultProvider: 'codex',
        },
      },
    } as any);
    expect(restored.providers).toEqual({
      ...DEFAULT_AGENT_SETTINGS.providers,
      codex: {
        ...DEFAULT_AGENT_SETTINGS.providers.codex,
        binaryPath: '/opt/codex',
      },
    });
    expect(restored.defaultProvider).toBe('codex');
    expect(restored.defaultRuntimeMode).toBe('approval-required');
  });
});
