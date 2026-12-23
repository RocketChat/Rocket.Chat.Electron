import { invoke } from '../../../ipc/renderer';
import { render, screen, userEvent } from '../../test-utils';
import { CredentialsForm } from './CredentialsForm';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
  Trans: () => null,
}));

jest.mock('../../../ipc/renderer', () => ({
  invoke: jest.fn(),
}));

describe('CredentialsForm', () => {
  beforeEach(() => jest.mocked(invoke).mockReset());

  it('offers only OAuth, with no personal access token fields', () => {
    render(
      <CredentialsForm
        workspaceUrl='https://chat.example.com/'
        onSaved={jest.fn()}
      />
    );

    expect(
      screen.getByRole('button', { name: 'agent.credentials.connect' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('says who gets the messages before the user connects', () => {
    render(
      <CredentialsForm
        workspaceUrl='https://chat.example.com/'
        onSaved={jest.fn()}
      />
    );

    expect(screen.getByText('agent.credentials.dataNotice')).toBeVisible();
  });

  it('shows the consent, then saves after Authorize', async () => {
    const user = userEvent.setup();
    const onSaved = jest.fn();
    jest.mocked(invoke).mockImplementation((async (channel: string) =>
      channel === 'agent/oauth-consent'
        ? {
            ok: true,
            consent: {
              appName: 'Rocket.Chat Desktop agent',
              user: { username: 'bob', avatar: null },
            },
          }
        : { ok: true }) as never);
    render(
      <CredentialsForm
        workspaceUrl='https://chat.example.com/'
        onSaved={onSaved}
      />
    );

    await user.click(
      screen.getByRole('button', { name: 'agent.credentials.connect' })
    );
    await user.click(
      await screen.findByRole('button', { name: 'agent.consent.authorize' })
    );

    expect(invoke).toHaveBeenLastCalledWith(
      'agent/connect-oauth',
      'https://chat.example.com/'
    );
    expect(onSaved).toHaveBeenCalled();
  });

  it('shows why the workspace refused, on the start screen', async () => {
    const user = userEvent.setup();
    jest
      .mocked(invoke)
      .mockResolvedValue({ ok: false, error: 'Registration is off' } as never);
    render(
      <CredentialsForm
        workspaceUrl='https://chat.example.com/'
        onSaved={jest.fn()}
      />
    );

    await user.click(
      screen.getByRole('button', { name: 'agent.credentials.connect' })
    );

    expect(await screen.findByText('Registration is off')).toBeInTheDocument();
  });
});
