import { invoke } from '../../ipc/renderer';
import { renderWithStore, screen, userEvent } from '../../ui/test-utils';
import { AgentWorkspaceAccess } from './AgentWorkspaceAccess';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', changeLanguage: jest.fn() },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

jest.mock('../../ipc/renderer', () => ({
  invoke: jest.fn(),
}));

const OAUTH = {
  refreshToken: 'r',
  expiresAt: 0,
  clientId: 'c',
  clientSecret: 's',
};

describe('AgentWorkspaceAccess', () => {
  it('lists only the workspaces the agent is authorized for, and revokes one', async () => {
    const user = userEvent.setup();
    jest.mocked(invoke).mockResolvedValue(undefined as never);
    renderWithStore(<AgentWorkspaceAccess />, {
      preloadedState: {
        servers: [
          {
            url: 'https://a.example/',
            title: 'A',
            agentCredentials: { userId: 'u', token: 't', oauth: OAUTH },
          },
          { url: 'https://b.example/', title: 'B' },
        ],
      },
    });

    expect(screen.getByText('A')).toBeInTheDocument();
    expect(screen.queryByText('B')).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {
        name: 'settings.options.agentWorkspaceAccess.revoke',
      })
    );

    expect(invoke).toHaveBeenCalledWith(
      'agent/revoke-access',
      'https://a.example/'
    );
  });

  it('says so when the agent has no workspace', () => {
    renderWithStore(<AgentWorkspaceAccess />, {
      preloadedState: { servers: [] },
    });

    expect(
      screen.getByText('settings.options.agentWorkspaceAccess.none')
    ).toBeInTheDocument();
  });
});
