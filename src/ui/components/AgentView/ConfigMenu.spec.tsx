import type { AgentProviderStatus } from '../../../agent/common';
import { fireEvent, render, screen } from '../../test-utils';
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

const ready = (
  provider: AgentProviderStatus['provider']
): AgentProviderStatus => ({
  provider,
  state: 'ready',
  version: '1.0.0',
  authLabel: null,
  message: null,
});

const openMenu = (props: Partial<Parameters<typeof ConfigMenu>[0]> = {}) => {
  const onProviderChange = jest.fn();
  render(
    <ConfigMenu
      provider='claude'
      providerStatuses={[ready('claude'), ready('codex'), ready('grok')]}
      isProviderLocked={false}
      onProviderChange={onProviderChange}
      options={[]}
      disabled={false}
      onChange={jest.fn()}
      {...props}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Claude Code' }));
  const option = (name: string) =>
    screen
      .getAllByRole('option')
      .find((item) => item.textContent?.includes(name)) as HTMLElement;
  return { onProviderChange, option };
};

describe('ConfigMenu agents', () => {
  it('lists the agents and changes the agent of a new conversation', () => {
    const { onProviderChange, option } = openMenu();

    expect(option('Claude Code')).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(option('Codex'));

    expect(onProviderChange).toHaveBeenCalledWith('codex');
  });

  it('keeps a started conversation with its agent', () => {
    const { onProviderChange, option } = openMenu({ isProviderLocked: true });

    for (const name of ['Codex', 'Grok']) {
      expect(option(name)).toHaveAttribute('aria-disabled', 'true');
      expect(option(name)).toHaveTextContent(
        'agent.provider.locked {"agent":"Claude Code"}'
      );
      fireEvent.click(option(name));
    }
    expect(option('Claude Code')).toHaveAttribute('aria-disabled', 'false');
    expect(onProviderChange).not.toHaveBeenCalled();
  });

  it('disables an agent that cannot start, with what the user must do', () => {
    const { onProviderChange, option } = openMenu({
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

    expect(option('Grok')).toHaveAttribute('aria-disabled', 'true');
    expect(option('Grok')).toHaveTextContent('Install Grok and try again.');
    fireEvent.click(option('Grok'));
    expect(onProviderChange).not.toHaveBeenCalled();
    expect(option('Codex')).toHaveAttribute('aria-disabled', 'false');
  });
});
