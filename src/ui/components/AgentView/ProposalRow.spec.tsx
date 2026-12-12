import { fireEvent } from '@testing-library/react';

import type { AgentEntry, AgentProposal } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import { render, screen, userEvent } from '../../test-utils';
import { ProposalRow } from './ProposalRow';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
  Trans: () => null,
}));

jest.mock('../../../ipc/renderer', () => ({
  invoke: jest.fn(),
}));

jest.mock('electron', () => ({ clipboard: { writeText: jest.fn() } }));

jest.mock('./AgentMarkdown', () => ({
  AgentMarkdown: ({ text }: { text: string }) => <p>{text}</p>,
}));

const entryOf = (proposal: Partial<AgentProposal> = {}): AgentEntry => ({
  kind: 'proposal',
  ref: 'proposal:P1',
  text: 'Hello team',
  data: {
    status: 'proposed',
    rid: 'GENERAL',
    room: { name: 'general', slug: 'general', type: 'c' },
    text: 'Hello team',
    messageId: 'M1',
    ...proposal,
  },
  createdAt: 0,
});

describe('ProposalRow', () => {
  beforeEach(() => jest.mocked(invoke).mockReset());

  it('shows the room and the message, and sends the edited text', async () => {
    const user = userEvent.setup();
    jest.mocked(invoke).mockResolvedValue(undefined as never);
    render(<ProposalRow entry={entryOf()} conversationId='C1' />);

    expect(screen.getByText('general')).toBeInTheDocument();
    expect(screen.getByText('Hello team')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'agent.proposal.edit' })
    );
    const box = screen.getByRole('textbox', { name: 'agent.proposal.edit' });
    // user-event types into the box without the change event React needs here.
    fireEvent.change(box, { target: { value: 'Hello everyone' } });
    await user.click(
      screen.getByRole('button', { name: 'agent.proposal.done' })
    );
    expect(screen.getByText('Hello everyone')).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'agent.proposal.send' })
    );

    expect(invoke).toHaveBeenCalledWith(
      'agent/send-proposal',
      'C1',
      'P1',
      'Hello everyone'
    );
  });

  it("asks before it replaces the user's draft, and keeps both on request", async () => {
    const user = userEvent.setup();
    jest
      .mocked(invoke)
      .mockResolvedValueOnce({ conflict: 'my own words' } as never)
      .mockResolvedValueOnce(null as never);
    render(<ProposalRow entry={entryOf()} conversationId='C1' />);

    await user.click(
      screen.getByRole('button', { name: 'agent.proposal.saveDraft' })
    );
    expect(await screen.findByText('my own words')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'agent.proposal.send' })
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'agent.proposal.keepBoth' })
    );

    expect(invoke).toHaveBeenNthCalledWith(
      1,
      'agent/draft-proposal',
      'C1',
      'P1',
      'Hello team',
      'ask'
    );
    expect(invoke).toHaveBeenNthCalledWith(
      2,
      'agent/draft-proposal',
      'C1',
      'P1',
      'Hello team',
      'both'
    );
  });

  it('offers no action after the send, only the link to the message', async () => {
    const user = userEvent.setup();
    render(
      <ProposalRow
        entry={entryOf({
          status: 'sent',
          byAgent: true,
          link: 'https://chat.example.com/channel/general?msg=M1',
        })}
        conversationId='C1'
      />
    );

    expect(screen.getByText('agent.proposal.sentByAgent')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'agent.proposal.send' })
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'agent.proposal.openMessage' })
    );
    expect(invoke).toHaveBeenCalledWith(
      'agent/open-link',
      'https://chat.example.com/channel/general?msg=M1'
    );
  });

  it('shows why a send failed and offers it again', () => {
    render(
      <ProposalRow
        entry={entryOf({ status: 'failed', error: 'Not allowed' })}
        conversationId='C1'
      />
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Not allowed');
    expect(
      screen.getByRole('button', { name: 'agent.proposal.send' })
    ).toBeEnabled();
  });
});
