import { fireEvent, waitFor } from '@testing-library/react';

import { invoke } from '../../ipc/renderer';
import { render, screen } from '../../ui/test-utils';
import { AgentMcpServers } from './AgentMcpServers';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, string>) =>
      options ? `${key} ${JSON.stringify(options)}` : key,
    i18n: { language: 'en', changeLanguage: jest.fn() },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

jest.mock('../../ipc/renderer', () => ({
  invoke: jest.fn(),
}));

const key = 'settings.options.agentMcpServers';

const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(`${key}.${label}`), {
    target: { value },
  });

describe('AgentMcpServers', () => {
  beforeEach(() => jest.mocked(invoke).mockReset());

  it('sends the token to the main process only, and clears the form', async () => {
    jest.mocked(invoke).mockResolvedValue(undefined as never);
    render(<AgentMcpServers servers={[]} onChange={jest.fn()} />);

    fill('name', 'docs');
    fill('url', 'https://docs.example.com/mcp');
    fill('token', 'secret');
    fireEvent.click(screen.getByRole('button', { name: `${key}.add` }));

    await waitFor(() =>
      expect(screen.getByLabelText(`${key}.token`)).toHaveValue('')
    );
    expect(invoke).toHaveBeenCalledWith('agent/add-mcp-server', {
      name: 'docs',
      url: 'https://docs.example.com/mcp',
      token: 'secret',
    });
  });

  it('says why a server cannot be added', async () => {
    jest.mocked(invoke).mockResolvedValue('taken' as never);
    render(<AgentMcpServers servers={[]} onChange={jest.fn()} />);

    fill('name', 'docs');
    fill('url', 'https://docs.example.com/mcp');
    fireEvent.click(screen.getByRole('button', { name: `${key}.add` }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      `${key}.problem.taken`
    );
  });

  it('turns a server off and shows that it has a token, not the token', () => {
    const onChange = jest.fn();
    const server = {
      id: 'd',
      name: 'docs',
      url: 'https://docs.example.com/mcp',
      enabled: true,
      hasToken: true,
    };
    render(<AgentMcpServers servers={[server]} onChange={onChange} />);

    fireEvent.click(
      screen.getByLabelText(
        `${key}.enabled ${JSON.stringify({ name: 'docs' })}`
      )
    );

    expect(onChange).toHaveBeenCalledWith([{ ...server, enabled: false }]);
    expect(
      screen.getByText(
        `${key}.withToken ${JSON.stringify({ url: server.url })}`
      )
    ).toBeInTheDocument();
  });
});
