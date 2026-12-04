import { invoke } from '../../../ipc/renderer';
import { render, screen, userEvent } from '../../test-utils';
import { CredentialsForm } from './CredentialsForm';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

jest.mock('../../../ipc/renderer', () => ({
  invoke: jest.fn(),
}));

describe('CredentialsForm', () => {
  it('opens the personal access tokens page of the workspace', async () => {
    const user = userEvent.setup();
    render(
      <CredentialsForm
        workspaceUrl='https://chat.example.com/sub/'
        onSaved={jest.fn()}
      />
    );

    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    await user.click(
      screen.getByRole('button', { name: 'agent.credentials.openTokens' })
    );

    expect(invoke).toHaveBeenCalledWith(
      'agent/open-link',
      'https://chat.example.com/sub/account/tokens'
    );
  });
});
