import type { AgentActionProposal, AgentEntry } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import { render, screen, userEvent } from '../../test-utils';
import { ActionRow } from './ActionRow';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
  Trans: () => null,
}));

jest.mock('../../../ipc/renderer', () => ({
  invoke: jest.fn(),
}));

const entryOf = (action: Partial<AgentActionProposal> = {}): AgentEntry => ({
  kind: 'action',
  ref: 'action:A1',
  text: 'Rooms: add people',
  data: {
    status: 'proposed',
    tool: 'invite_to_room',
    args: { roomId: 'R1', usernames: ['ivan', 'jose'] },
    group: 'membership',
    title: 'Rooms: add people',
    room: 'desktop-agents',
    details: [{ label: 'usernames', value: 'ivan, jose' }],
    ...action,
  },
  createdAt: 0,
});

describe('ActionRow', () => {
  beforeEach(() => {
    jest.mocked(invoke).mockReset();
    jest.mocked(invoke).mockResolvedValue(undefined as never);
  });

  it('shows the action, its room and its arguments, and approves it', async () => {
    const user = userEvent.setup();
    render(<ActionRow entry={entryOf()} conversationId='C1' />);

    expect(
      screen.getByText('agent.action.titles.invite_to_room')
    ).toBeInTheDocument();
    expect(screen.getByText('desktop-agents')).toBeInTheDocument();
    expect(screen.getByText('ivan, jose')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'agent.action.approve' })
    );
    expect(invoke).toHaveBeenCalledWith('agent/approve-action', 'C1', 'A1');
  });

  it('denies the action', async () => {
    const user = userEvent.setup();
    render(<ActionRow entry={entryOf()} conversationId='C1' />);

    await user.click(screen.getByRole('button', { name: 'agent.action.deny' }));
    expect(invoke).toHaveBeenCalledWith('agent/deny-action', 'C1', 'A1');
  });

  it('shows the result and no buttons once the action ran', () => {
    render(
      <ActionRow
        entry={entryOf({ status: 'done', result: 'Added @ivan.' })}
        conversationId='C1'
      />
    );

    expect(screen.getByText('Added @ivan.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows why a failed action failed and lets the user try again', () => {
    render(
      <ActionRow
        entry={entryOf({ status: 'failed', error: 'Not allowed' })}
        conversationId='C1'
      />
    );

    expect(screen.getByText('agent.action.failed')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'agent.action.retry' })
    ).toBeInTheDocument();
  });
});
