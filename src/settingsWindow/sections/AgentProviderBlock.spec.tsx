import type { TFunction } from 'i18next';

import type {
  AgentProviderSettings,
  AgentProviderStatus,
} from '../../agent/common';
import { invoke } from '../../ipc/renderer';
import { render, screen, userEvent } from '../../ui/test-utils';
import { AgentProviderBlock, statusView } from './AgentProviderBlock';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options ? `${key} ${JSON.stringify(options)}` : key,
    i18n: { language: 'en', changeLanguage: jest.fn() },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

jest.mock('../../ipc/renderer', () => ({
  invoke: jest.fn(),
}));

const key = 'settings.options.agentProvider';
const t = ((name: string, options?: Record<string, unknown>) =>
  options ? `${name} ${JSON.stringify(options)}` : name) as TFunction;

const status = (change: Partial<AgentProviderStatus>): AgentProviderStatus => ({
  provider: 'claude',
  state: 'ready',
  version: null,
  authLabel: null,
  message: null,
  ...change,
});

const settings: AgentProviderSettings = {
  enabled: true,
  binaryPath: '',
  homePath: '',
  launchArgs: '',
};

describe('statusView', () => {
  it('says an agent is off, whatever the last check said', () => {
    expect(statusView(false, status({}), t, 'Grok')).toEqual({
      tag: `${key}.status.disabled`,
      variant: 'secondary',
      detail: `${key}.offHint {"agent":"Grok"}`,
    });
  });

  it('names the login and the version of a ready agent', () => {
    expect(
      statusView(
        true,
        status({ authLabel: 'Claude Team Subscription', version: '2.1.333' }),
        t,
        'Claude Code'
      )
    ).toEqual({
      tag: `${key}.status.signedIn`,
      variant: 'primary',
      detail: `Claude Team Subscription · ${key}.status.version {"version":"2.1.333"}`,
    });
    expect(statusView(true, status({}), t, 'Claude Code')).toMatchObject({
      tag: `${key}.status.ready`,
      detail: '',
    });
  });

  it('tells what to do when the agent cannot start', () => {
    expect(
      statusView(
        true,
        status({ state: 'not-installed', message: 'Install claude.' }),
        t,
        'Claude Code'
      )
    ).toEqual({
      tag: `${key}.status.notInstalled`,
      variant: 'danger',
      detail: 'Install claude.',
    });
    expect(
      statusView(
        true,
        status({ state: 'not-authenticated', message: 'Log in.' }),
        t,
        'Claude Code'
      )
    ).toMatchObject({ tag: `${key}.status.notSignedIn`, variant: 'warning' });
    expect(statusView(true, null, t, 'Claude Code')).toMatchObject({
      tag: `${key}.status.checking`,
    });
  });
});

describe('AgentProviderBlock', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (invoke as jest.Mock).mockResolvedValue(null);
  });

  it('names the switch after the agent and turns the agent off', async () => {
    const onChange = jest.fn();
    const user = userEvent.setup();
    render(
      <AgentProviderBlock
        provider='codex'
        settings={settings}
        status={status({ provider: 'codex' })}
        onChange={onChange}
        checking={false}
        checks={1}
        onCheckAgain={jest.fn()}
      />
    );

    await user.click(screen.getByRole('checkbox', { name: 'Codex' }));

    expect(onChange).toHaveBeenCalledWith({ enabled: false });
  });

  it('shows the launch options only on request', async () => {
    const user = userEvent.setup();
    render(
      <AgentProviderBlock
        provider='codex'
        settings={settings}
        status={status({ provider: 'codex' })}
        onChange={jest.fn()}
        checking={false}
        checks={1}
        onCheckAgain={jest.fn()}
      />
    );
    const options = screen.getByRole('button', {
      name: `${key}.optionsAgent {"agent":"Codex"}`,
    });

    expect(options).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByPlaceholderText('codex')).toBeNull();
    await user.click(options);
    expect(options).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByPlaceholderText('codex')).toBeInTheDocument();
    // Only Claude Code can load the user's own setup.
    expect(
      screen.queryByRole('checkbox', { name: /userSetup\.title/ })
    ).toBeNull();
  });

  it('turns on the user setup of Claude Code from its launch options', async () => {
    const onChange = jest.fn();
    const user = userEvent.setup();
    render(
      <AgentProviderBlock
        provider='claude'
        settings={settings}
        status={status({ provider: 'claude' })}
        onChange={onChange}
        checking={false}
        checks={1}
        onCheckAgain={jest.fn()}
      />
    );

    await user.click(
      screen.getByRole('button', {
        name: `${key}.optionsAgent {"agent":"Claude Code"}`,
      })
    );
    const userSetup = screen.getByRole('checkbox', {
      name: `${key}.userSetup.title {"agent":"Claude Code"}`,
    });
    expect(userSetup).not.toBeChecked();
    await user.click(userSetup);

    expect(onChange).toHaveBeenCalledWith({ userSetup: true });
  });
});
