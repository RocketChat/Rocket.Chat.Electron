import type {
  AgentConfigOption,
  AgentProvider,
  AgentProviderDetails,
  AgentProviderStatus,
} from '../../../agent/common';
import { DEFAULT_AGENT_SETTINGS } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import { fireEvent, renderWithStore, screen, within } from '../../test-utils';
import { ConfigMenu } from './ConfigMenu';

jest.mock('../../../ipc/renderer', () => ({ invoke: jest.fn() }));

// The usage stays unanswered, unless a test gives an answer.
beforeEach(() => {
  jest.mocked(invoke).mockReset();
  jest.mocked(invoke).mockReturnValue(new Promise(() => undefined));
});

// Grok has a sandbox on macOS and Linux only.
const GROK_WARNING =
  process.platform === 'win32'
    ? 'agent.provider.grokWarning'
    : 'agent.provider.grokSandboxed';

const USAGE: AgentProviderDetails = {
  provider: 'claude',
  update: null,
  usage: [
    {
      kind: 'session',
      usedPercent: 38,
      resetsAt: Date.now() + 2 * 60 * 60_000,
    },
    { kind: 'weekly', usedPercent: 95, resetsAt: null },
  ],
};

// Each agent answers with its own usage; Codex has spent 20% of its week, and Grok 97% of its month.
const answerUsage = () =>
  jest.mocked(invoke).mockImplementation(((
    _channel: string,
    provider: AgentProvider
  ) =>
    Promise.resolve(
      provider === 'claude'
        ? USAGE
        : {
            provider,
            update: null,
            usage: [
              {
                kind: provider === 'codex' ? 'weekly' : 'monthly',
                usedPercent: provider === 'codex' ? 20 : 97,
                resetsAt: null,
              },
            ],
          }
    )) as typeof invoke);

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
  opencode: [],
};

const openMenu = (
  props: Partial<Parameters<typeof ConfigMenu>[0]> = {},
  favoriteModels: { provider: AgentProvider; model: string }[] = []
) => {
  const onProviderChange = jest.fn();
  const onChange = jest.fn();
  const onRuntimeModeChange = jest.fn();
  const onMessageToolsChange = jest.fn();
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
      messageTools={{ draft: false, send: false, actions: [] }}
      onMessageToolsChange={onMessageToolsChange}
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
    onMessageToolsChange,
    tab,
    models,
    modelNames,
  };
};

describe('ConfigMenu models', () => {
  it("lists every model the conversation's agent offers", () => {
    const { modelNames } = openMenu();

    expect(modelNames()).toEqual([
      expect.stringContaining('Opus 5.5'),
      expect.stringContaining('Opus 4.6'),
      expect.stringContaining('Sonnet 5.5'),
    ]);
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

    fireEvent.keyDown(window, { key: '3', ...modifier });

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

  it('offers an installed agent that is turned off, and turns it on only on request', () => {
    const { store, tab } = openMenu({
      providerStatuses: [
        ready('claude'),
        ready('codex'),
        { ...off('grok'), installed: true },
        off('opencode'),
      ],
    });

    expect(
      within(screen.getByRole('toolbar')).queryByRole('button', {
        name: /^OpenCode/,
      })
    ).not.toBeInTheDocument();
    expect(tab('Grok')).toHaveAccessibleName(
      'Grok: agent.provider.off {"agent":"Grok"}'
    );
    fireEvent.click(tab('Grok'));
    expect(store.getState().agentSettings.providers.grok.enabled).toBe(false);
    expect(screen.getByText(GROK_WARNING)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', {
        name: 'agent.provider.turnOn {"agent":"Grok"}',
      })
    );
    expect(store.getState().agentSettings.providers.grok.enabled).toBe(true);
    expect(store.getState().agentSettings.providers.claude.enabled).toBe(true);
  });

  it('leaves the favorites of an installed, turned-off agent out of the search', () => {
    const { modelNames } = openMenu(
      {
        providerStatuses: [
          ready('claude'),
          { ...off('codex'), installed: true },
          ready('grok'),
        ],
      },
      [
        { provider: 'codex', model: 'gpt-6' },
        { provider: 'claude', model: 'opus-4.6' },
      ]
    );

    fireEvent.change(
      screen.getByRole('textbox', { name: 'agent.model.search' }),
      {
        target: { value: 'p' },
      }
    );

    expect(modelNames()).toEqual([expect.stringContaining('Opus 4.6')]);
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

    fireEvent.mouseEnter(models()[2]);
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

  it("shows how much of the agent's plan is left", async () => {
    answerUsage();
    openMenu();

    expect(
      await screen.findByTitle(/usage\.session · .*"left":62/)
    ).toHaveTextContent('62%');
    expect(screen.getByTitle(/usage\.weekly · .*"left":5/)).toHaveTextContent(
      '5%'
    );
  });

  it('shows the usage of the agent whose tab is open, and none on Favorites', async () => {
    answerUsage();
    const { tab } = openMenu({}, [{ provider: 'claude', model: 'opus-5.5' }]);

    expect(screen.queryByTitle(/usage\./)).not.toBeInTheDocument();
    fireEvent.click(tab('Codex'));
    expect(
      await screen.findByTitle(/^Codex · .*usage\.weekly · .*"left":80/)
    ).toHaveTextContent('80%');
    expect(screen.queryByTitle(/usage\.session/)).not.toBeInTheDocument();
  });

  it('marks an agent with little usage left in the rail', async () => {
    answerUsage();
    const { tab } = openMenu();

    await screen.findByTitle(/usage\.session/);
    expect(tab('Grok')).toHaveAccessibleName(/^Grok: .*"left":3/);
    expect(tab('Codex')).toHaveAccessibleName('Codex');
  });

  it('asks every agent that can start for its usage on open, at most once a minute', async () => {
    answerUsage();
    const now = jest.spyOn(Date, 'now').mockReturnValue(4_000_000_000_000);
    const asked = () =>
      jest
        .mocked(invoke)
        .mock.calls.filter(([channel]) => channel === 'agent/provider-details')
        .map(([, provider]) => provider);
    const reopen = () => {
      fireEvent.keyDown(document.body, { key: 'Escape' });
      fireEvent.click(screen.getByRole('button', { expanded: false }));
    };
    try {
      openMenu({
        providerStatuses: [
          ready('claude'),
          ready('codex'),
          { ...ready('grok'), state: 'not-authenticated' },
        ],
      });
      expect(asked()).toEqual(['claude', 'codex']);
      reopen();
      expect(asked()).toHaveLength(2);

      now.mockReturnValue(4_000_000_000_000 + 61_000);
      reopen();
      expect(asked()).toEqual(['claude', 'codex', 'claude', 'codex']);
      await screen.findByTitle(/usage\.session/);
    } finally {
      now.mockRestore();
    }
  });

  it('closes only the access menu on Escape while it is open', () => {
    openMenu();
    const access = screen.getByRole('button', {
      name: 'agent.runtimeMode.approval-required.label',
    });
    fireEvent.click(access);
    expect(
      screen.getByRole('listbox', { name: 'agent.runtimeMode.title' })
    ).toBeInTheDocument();

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(
      screen.queryByRole('listbox', { name: 'agent.runtimeMode.title' })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('toolbar')).toBeInTheDocument();
    expect(access).toHaveFocus();

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
  });

  it('reads the saved usage before the picker opens', () => {
    renderWithStore(
      <ConfigMenu
        provider='claude'
        providerStatuses={[ready('claude')]}
        isProviderLocked={false}
        onProviderChange={jest.fn()}
        configs={CONFIGS}
        onChange={jest.fn()}
        runtimeMode='approval-required'
        onRuntimeModeChange={jest.fn()}
        messageTools={{ draft: false, send: false, actions: [] }}
        onMessageToolsChange={jest.fn()}
        disabled={false}
      />
    );

    expect(
      jest
        .mocked(invoke)
        .mock.calls.filter(
          ([channel]) => channel === 'agent/last-provider-details'
        )
        .map(([, provider]) => provider)
    ).toEqual(['claude', 'codex', 'grok', 'opencode']);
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

  it("changes the message tools of the conversation, not the app's settings", () => {
    const { store, onMessageToolsChange } = openMenu();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'agent.runtimeMode.approval-required.label',
      })
    );

    fireEvent.click(
      screen.getByRole('switch', {
        name: /agent.runtimeMode.messages.send.label/,
      })
    );
    fireEvent.keyDown(
      screen.getByRole('switch', {
        name: /agent.runtimeMode.messages.draft.label/,
      }),
      { key: 'Enter' }
    );

    expect(onMessageToolsChange.mock.calls).toEqual([
      [{ draft: false, send: true, actions: [] }],
      [{ draft: true, send: false, actions: [] }],
    ]);
    expect(store.getState().agentSettings.sendToolEnabled).toBe(false);
    expect(store.getState().agentSettings.draftToolEnabled).toBe(false);
  });

  it('shows the message tools of the conversation', () => {
    openMenu({ messageTools: { draft: true, send: true, actions: [] } });
    fireEvent.click(
      screen.getByRole('button', {
        name: 'agent.runtimeMode.approval-required.label',
      })
    );

    expect(
      screen.getByRole('switch', {
        name: /agent.runtimeMode.messages.send.label/,
      })
    ).toHaveAttribute('aria-checked', 'true');
  });

  it('keeps the send switch off for an agent that never asks first', () => {
    const { onMessageToolsChange } = openMenu({
      provider: 'grok',
      runtimeMode: 'auto',
      messageTools: { draft: false, send: true, actions: [] },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'agent.runtimeMode.auto.label' })
    );
    const send = screen.getByRole('switch', {
      name: /agent.runtimeMode.messages.send.label/,
    });

    fireEvent.click(send);

    expect(send).toHaveAttribute('aria-checked', 'false');
    expect(onMessageToolsChange).not.toHaveBeenCalled();
    expect(
      screen.getByText('agent.runtimeMode.messages.send.unavailable')
    ).toBeInTheDocument();
  });
});
