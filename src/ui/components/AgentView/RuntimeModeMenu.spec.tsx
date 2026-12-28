import type {
  AgentMessageTools,
  AgentProvider,
  AgentRuntimeMode,
} from '../../../agent/common';
import { fireEvent, renderWithStore, screen, within } from '../../test-utils';
import { RuntimeModeMenu } from './RuntimeModeMenu';

// Fuselage hides a dropdown until it measures its anchor, which jsdom cannot.
jest.mock('@rocket.chat/fuselage', () => ({
  __esModule: true,
  ...jest.requireActual('@rocket.chat/fuselage'),
  Dropdown: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

const renderMenu = ({
  provider = 'claude',
  mode = 'approval-required',
  messageTools = { draft: false, send: false, actions: [] },
}: {
  provider?: AgentProvider;
  mode?: AgentRuntimeMode;
  messageTools?: AgentMessageTools;
} = {}) => {
  const onChange = jest.fn();
  const onMessageToolsChange = jest.fn();
  const { store } = renderWithStore(
    <RuntimeModeMenu
      provider={provider}
      mode={mode}
      disabled={false}
      onChange={onChange}
      messageTools={messageTools}
      onMessageToolsChange={onMessageToolsChange}
    />
  );
  const button = screen.getByRole('button', {
    name: new RegExp(`^agent.runtimeMode.${mode}.label`),
  });
  return { store, onChange, onMessageToolsChange, button };
};

const openModes = async (button: HTMLElement) => {
  fireEvent.click(button);
  const listbox = await screen.findByRole('listbox', {
    name: 'agent.runtimeMode.title',
  });
  return within(listbox).getAllByRole('option');
};

const workspaceRow = () =>
  screen.getByRole('button', { name: /^agent.runtimeMode.workspace.title/ });

const openWorkspace = async (button: HTMLElement) => {
  await openModes(button);
  fireEvent.click(workspaceRow());
};

describe('RuntimeModeMenu', () => {
  it('shows the mode as an icon only, named for screen readers', async () => {
    const { button } = renderMenu({ mode: 'full-access' });

    expect(button).not.toHaveTextContent('agent.runtimeMode');
    expect(button).toHaveAttribute(
      'title',
      'agent.runtimeMode.full-access.label · agent.runtimeMode.full-access.description'
    );
  });

  it("offers only the access modes of the conversation's agent", async () => {
    const { button } = renderMenu({ provider: 'grok' });

    const modes = await openModes(button);
    ['approval-required', 'auto', 'full-access'].forEach((mode, index) =>
      expect(modes[index]).toHaveTextContent(`agent.runtimeMode.${mode}.label`)
    );
    expect(modes).toHaveLength(3);
  });

  it('changes the access mode the user picks', async () => {
    const { button, onChange } = renderMenu();

    expect(await openModes(button)).toHaveLength(4);
    fireEvent.click(screen.getByText('agent.runtimeMode.full-access.label'));

    expect(onChange).toHaveBeenCalledWith('full-access');
  });

  it('closes on Escape and gives the focus back to its button', async () => {
    const { button } = renderMenu();
    await openModes(button);

    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(
      screen.queryByRole('listbox', { name: 'agent.runtimeMode.title' })
    ).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it("changes the message tools of the conversation, not the app's settings", async () => {
    const { button, store, onMessageToolsChange } = renderMenu();
    await openWorkspace(button);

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

  it('shows the message tools of the conversation', async () => {
    const { button } = renderMenu({
      messageTools: { draft: true, send: true, actions: [] },
    });
    await openWorkspace(button);

    expect(
      screen.getByRole('switch', {
        name: /agent.runtimeMode.messages.send.label/,
      })
    ).toHaveAttribute('aria-checked', 'true');
  });

  it('keeps the send switch off for an agent that never asks first', async () => {
    const { button, onMessageToolsChange } = renderMenu({
      provider: 'grok',
      mode: 'auto',
      messageTools: { draft: false, send: true, actions: [] },
    });
    await openWorkspace(button);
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

  it('keeps the workspace switches on their own page, named on the modes page', async () => {
    const { button } = renderMenu({
      messageTools: { draft: true, send: false, actions: ['personal'] },
    });
    await openModes(button);

    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(workspaceRow()).toHaveTextContent(
      'agent.runtimeMode.messages.draft.label, agent.runtimeMode.actions.personal.label'
    );
  });

  it('says that the agent asks first when no workspace switch is on', async () => {
    const { button } = renderMenu();
    await openModes(button);

    expect(workspaceRow()).toHaveTextContent(
      'agent.runtimeMode.workspace.none'
    );
  });

  it('goes back to the modes with the back button or Escape', async () => {
    const { button } = renderMenu();
    await openWorkspace(button);

    fireEvent.click(
      screen.getByRole('button', { name: 'agent.runtimeMode.workspace.back' })
    );
    expect(
      screen.getByRole('listbox', { name: 'agent.runtimeMode.title' })
    ).toBeInTheDocument();

    fireEvent.click(workspaceRow());
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(
      screen.getByRole('listbox', { name: 'agent.runtimeMode.title' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  it('opens on the modes again after it closed on the workspace page', async () => {
    const { button } = renderMenu();
    await openWorkspace(button);
    fireEvent.click(button);

    await openModes(button);
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });
});
