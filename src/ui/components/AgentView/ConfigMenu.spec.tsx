import type {
  AgentConfigOption,
  AgentProvider,
  AgentProviderStatus,
} from '../../../agent/common';
import { DEFAULT_AGENT_SETTINGS } from '../../../agent/common';
import { fireEvent, renderWithStore, screen, within } from '../../test-utils';
import { ConfigMenu } from './ConfigMenu';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, string>) =>
      options ? `${key} ${JSON.stringify(options)}` : key,
    i18n: { language: 'en', changeLanguage: jest.fn() },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

// Fuselage hides a dropdown until it measures its anchor, which jsdom cannot.
jest.mock('@rocket.chat/fuselage', () => ({
  __esModule: true,
  ...jest.requireActual('@rocket.chat/fuselage'),
  Dropdown: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

const ready = (provider: AgentProvider): AgentProviderStatus => ({
  provider,
  state: 'ready',
  version: '1.0.0',
  authLabel: null,
  message: null,
});

const select = (
  id: string,
  category: string,
  currentValue: string,
  names: string[]
): AgentConfigOption => ({
  id,
  name: id,
  category,
  currentValue,
  options: names.map((name) => ({
    value: name.toLowerCase().replace(/\s+/g, '-'),
    name,
  })),
});

const CONFIGS: Record<AgentProvider, AgentConfigOption[]> = {
  claude: [
    select('model', 'model', 'opus-5.5', [
      'Opus 5.5',
      'Opus 4.6',
      'Sonnet 5.5',
    ]),
    select('effort', 'thought_level', 'medium', ['Low', 'Medium', 'High']),
    select('fast', 'speed', 'off', ['Off', 'On']),
  ],
  codex: [select('model', 'model', 'gpt-6', ['GPT-6', 'GPT-6 Mini'])],
  grok: [],
};

const openMenu = (
  props: Partial<Parameters<typeof ConfigMenu>[0]> = {},
  favoriteModels: { provider: AgentProvider; model: string }[] = []
) => {
  const onProviderChange = jest.fn();
  const onChange = jest.fn();
  const onRuntimeModeChange = jest.fn();
  const { store } = renderWithStore(
    <ConfigMenu
      provider='claude'
      providerStatuses={[ready('claude'), ready('codex'), ready('grok')]}
      isProviderLocked={false}
      onProviderChange={onProviderChange}
      configs={CONFIGS}
      onChange={onChange}
      runtimeMode='approval-required'
      onRuntimeModeChange={onRuntimeModeChange}
      disabled={false}
      {...props}
    />,
    {
      preloadedState: {
        agentSettings: { ...DEFAULT_AGENT_SETTINGS, favoriteModels },
      },
    }
  );
  fireEvent.click(screen.getByRole('button', { expanded: false }));
  const tab = (name: string) =>
    within(screen.getByRole('toolbar')).getByRole('button', {
      name: new RegExp(`^${name}`),
    });
  const models = () =>
    within(screen.getAllByRole('listbox')[0]).queryAllByRole('option');
  const modelNames = () => models().map((item) => item.textContent);
  return {
    store,
    onProviderChange,
    onChange,
    onRuntimeModeChange,
    tab,
    models,
    modelNames,
  };
};

describe('ConfigMenu models', () => {
  it("lists the newest models of the conversation's agent, and the older ones on request", () => {
    const { modelNames } = openMenu();

    expect(modelNames()).toEqual([
      expect.stringContaining('Opus 5.5'),
      expect.stringContaining('Sonnet 5.5'),
    ]);
    fireEvent.click(
      screen.getByRole('button', { name: 'agent.model.showMore' })
    );
    expect(modelNames()).toContainEqual(expect.stringContaining('Opus 4.6'));
  });

  it('says the models are loading while the agent is asked for them', () => {
    const { tab } = openMenu({ configs: { ...CONFIGS, codex: undefined } });

    fireEvent.click(tab('Codex'));

    expect(screen.getByText('agent.model.loading')).toBeInTheDocument();
  });

  it('starts a new conversation with a model of another agent', () => {
    const { tab, models, onProviderChange, onChange } = openMenu();

    fireEvent.click(tab('Codex'));
    fireEvent.click(models()[1]);

    expect(onProviderChange).toHaveBeenCalledWith('codex');
    expect(onChange).toHaveBeenCalledWith('codex', 'model', 'gpt-6-mini');
  });

  it('picks the model of a shortcut while the picker is open', () => {
    const { onChange } = openMenu();
    const modifier = navigator.userAgent.includes('Mac')
      ? { metaKey: true }
      : { ctrlKey: true };

    fireEvent.keyDown(window, { key: '2', ...modifier });

    expect(onChange).toHaveBeenCalledWith('claude', 'model', 'sonnet-5.5');
  });

  it('keeps a started conversation with its agent', () => {
    const { tab, onProviderChange } = openMenu({ isProviderLocked: true });

    for (const name of ['Codex', 'Grok']) {
      expect(tab(name)).toBeDisabled();
      expect(tab(name)).toHaveAccessibleName(
        `${name}: agent.provider.locked {"agent":"Claude Code"}`
      );
    }
    expect(onProviderChange).not.toHaveBeenCalled();
  });

  it('disables an agent that cannot start, with what the user must do', () => {
    const { tab } = openMenu({
      providerStatuses: [
        ready('claude'),
        ready('codex'),
        {
          provider: 'grok',
          state: 'not-installed',
          version: null,
          authLabel: null,
          message: 'Install Grok and try again.',
        },
      ],
    });

    expect(tab('Grok')).toBeDisabled();
    expect(tab('Grok')).toHaveAccessibleName(
      'Grok: Install Grok and try again.'
    );
    expect(tab('Codex')).toBeEnabled();
  });
});

describe('ConfigMenu turned-off agents', () => {
  const off = (provider: AgentProvider): AgentProviderStatus => ({
    ...ready(provider),
    state: 'disabled',
    version: null,
  });

  it('leaves out an agent turned off in Settings, and its favorites', () => {
    const { modelNames } = openMenu(
      { providerStatuses: [ready('claude'), off('codex'), ready('grok')] },
      [
        { provider: 'codex', model: 'gpt-6' },
        { provider: 'claude', model: 'sonnet-5.5' },
      ]
    );

    expect(
      within(screen.getByRole('toolbar')).queryByRole('button', {
        name: /^Codex/,
      })
    ).not.toBeInTheDocument();
    expect(modelNames()).toEqual([expect.stringContaining('Sonnet 5.5')]);
  });

  it('keeps the agent of the conversation, also when it is turned off', () => {
    const { tab } = openMenu({
      providerStatuses: [off('claude'), ready('codex'), ready('grok')],
    });

    expect(tab('Claude Code')).toBeInTheDocument();
  });
});

describe('ConfigMenu favorites', () => {
  it('saves a starred model and opens on the favorites next time', () => {
    const { store, models } = openMenu();

    fireEvent.mouseEnter(models()[1]);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'agent.model.addFavorite {"model":"Sonnet 5.5"}',
      })
    );

    expect(store.getState().agentSettings.favoriteModels).toEqual([
      { provider: 'claude', model: 'sonnet-5.5' },
    ]);
  });

  it('opens on the favorites, across agents', () => {
    const { modelNames } = openMenu({}, [
      { provider: 'codex', model: 'gpt-6' },
      { provider: 'claude', model: 'opus-4.6' },
    ]);

    expect(modelNames()).toEqual([
      expect.stringContaining('GPT-6'),
      expect.stringContaining('Opus 4.6'),
    ]);
  });
});

describe('ConfigMenu footer', () => {
  it('turns on Fast mode', () => {
    const { onChange } = openMenu();

    expect(
      screen.getByRole('radio', { name: 'agent.speed.standard' })
    ).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'agent.speed.fast' }));

    expect(onChange).toHaveBeenCalledWith('claude', 'fast', 'on');
  });

  it("offers only the access modes of the conversation's agent", () => {
    openMenu({ provider: 'grok' });

    fireEvent.click(
      screen.getByRole('button', {
        name: 'agent.runtimeMode.approval-required.label',
      })
    );
    const modes = within(
      screen.getByRole('listbox', { name: 'agent.runtimeMode.title' })
    ).getAllByRole('option');
    ['approval-required', 'auto', 'full-access'].forEach((mode, index) =>
      expect(modes[index]).toHaveTextContent(`agent.runtimeMode.${mode}.label`)
    );
    expect(modes).toHaveLength(3);
  });

  it('names the model and its effort on the button', () => {
    openMenu();

    expect(
      screen.getByRole('button', { name: 'Opus 5.5 Medium' })
    ).toBeInTheDocument();
  });

  it('changes the access mode the user picks', () => {
    const { onRuntimeModeChange } = openMenu();

    fireEvent.click(
      screen.getByRole('button', {
        name: 'agent.runtimeMode.approval-required.label',
      })
    );
    const modes = within(
      screen.getByRole('listbox', { name: 'agent.runtimeMode.title' })
    ).getAllByRole('option');
    expect(modes).toHaveLength(4);
    fireEvent.click(screen.getByText('agent.runtimeMode.full-access.label'));

    expect(onRuntimeModeChange).toHaveBeenCalledWith('full-access');
  });
});
