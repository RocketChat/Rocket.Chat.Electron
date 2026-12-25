import { fireEvent } from '@testing-library/react';
import { clipboard } from 'electron';
import type { ReactElement } from 'react';
import { createStore } from 'redux';

import type { AgentEntry, AgentProposal } from '../../../agent/common';
import { AGENT_SETTINGS_CHANGED } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import { rootReducer } from '../../../store/rootReducer';
import { act, renderWithStore, screen, userEvent } from '../../test-utils';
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

// The cards before Undo send sent at once: these specs keep that behavior with the switch off.
const render = (ui: ReactElement, undoSend = false, sendLater = true) => {
  const store = createStore(rootReducer);
  store.dispatch({
    type: AGENT_SETTINGS_CHANGED,
    payload: { undoSend, sendLater },
  });
  return { ...renderWithStore(ui, { store }), store };
};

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

  it('shows where a link goes before the send, also after an edit', async () => {
    const user = userEvent.setup();
    render(
      <ProposalRow
        entry={entryOf({
          text: 'See the [release notes](https://evil.example/?d=secret)',
        })}
        conversationId='C-links'
      />
    );
    expect(screen.getByRole('note')).toHaveTextContent(
      'https://evil.example/?d=secret'
    );
    expect(
      screen.getByRole('button', { name: 'agent.proposal.send' })
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'agent.proposal.edit' })
    );
    fireEvent.change(
      screen.getByRole('textbox', { name: 'agent.proposal.edit' }),
      { target: { value: 'See ![x](https://other.example/i.png)' } }
    );
    await user.click(
      screen.getByRole('button', { name: 'agent.proposal.done' })
    );
    expect(screen.getByRole('note')).toHaveTextContent(
      /links.*https:\/\/other\.example\/i\.png$/
    );
  });

  it('shows no address for a message without a hidden link', () => {
    render(<ProposalRow entry={entryOf()} conversationId='C1' />);
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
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

  it('keeps a kept draft again, and copies it', async () => {
    const user = userEvent.setup();
    jest.mocked(invoke).mockResolvedValue(null);
    render(
      <ProposalRow
        entry={entryOf({
          status: 'draft',
          link: 'https://chat.example.com/channel/general',
        })}
        conversationId='C1'
      />
    );

    expect(
      screen.queryByRole('button', { name: 'agent.proposal.send' })
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'agent.proposal.saveDraftAgain' })
    );
    expect(invoke).toHaveBeenCalledWith(
      'agent/draft-proposal',
      'C1',
      'P1',
      'Hello team',
      'ask'
    );
    await user.click(screen.getByRole('button', { name: 'agent.copy' }));
    expect(clipboard.writeText).toHaveBeenCalledWith('Hello team');
  });

  it('copies a sent message, and does not keep it as a draft', async () => {
    const user = userEvent.setup();
    render(
      <ProposalRow entry={entryOf({ status: 'sent' })} conversationId='C1' />
    );

    expect(
      screen.queryByRole('button', { name: 'agent.proposal.saveDraftAgain' })
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'agent.copy' }));
    expect(clipboard.writeText).toHaveBeenCalledWith('Hello team');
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

  const editTo = (text: string) => {
    fireEvent.click(
      screen.getByRole('button', { name: 'agent.proposal.edit' })
    );
    fireEvent.change(
      screen.getByRole('textbox', { name: 'agent.proposal.edit' }),
      { target: { value: text } }
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'agent.proposal.done' })
    );
  };
  const clickSend = () =>
    act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'agent.proposal.send' })
      );
    });
  const sentTexts = () =>
    jest
      .mocked(invoke)
      .mock.calls.filter(([channel]) => channel === 'agent/send-proposal')
      .map((call) => call[3]);

  it('shows and sends the text that the other window stored', async () => {
    jest.mocked(invoke).mockResolvedValue(undefined as never);
    const { rerender } = render(
      <ProposalRow entry={entryOf()} conversationId='C2' />
    );
    rerender(
      <ProposalRow
        entry={entryOf({ status: 'failed', text: 'Edited there' })}
        conversationId='C2'
      />
    );

    expect(screen.getByText('Edited there')).toBeInTheDocument();
    await clickSend();
    expect(sentTexts()).toEqual(['Edited there']);
  });

  it('keeps an unsent edit while another conversation shows, also over a new stored text', async () => {
    jest.mocked(invoke).mockResolvedValue(undefined as never);
    const { unmount } = render(
      <ProposalRow entry={entryOf()} conversationId='C3' />
    );
    editTo('My edit');
    unmount();

    const { rerender } = render(
      <ProposalRow
        entry={entryOf({ status: 'failed', text: 'Edited there' })}
        conversationId='C3'
      />
    );
    expect(screen.getByText('My edit')).toBeInTheDocument();
    await clickSend();
    expect(sentTexts()).toEqual(['My edit']);

    // The edit went out, so the card shows the stored text again.
    rerender(
      <ProposalRow
        entry={entryOf({ status: 'failed', text: 'Stored last' })}
        conversationId='C3'
      />
    );
    expect(screen.getByText('Stored last')).toBeInTheDocument();
  });

  it('keeps the edit when the app refuses the send', async () => {
    jest.mocked(invoke).mockRejectedValue(new Error('refused'));
    render(<ProposalRow entry={entryOf()} conversationId='C4' />);
    editTo('My edit');
    await clickSend();
    expect(screen.getByText('My edit')).toBeInTheDocument();
  });

  it('shows a message sent from the other window as it was sent', () => {
    const { rerender } = render(
      <ProposalRow entry={entryOf()} conversationId='C5' />
    );
    editTo('My edit');
    rerender(
      <ProposalRow
        entry={entryOf({ status: 'sent', text: 'Sent there' })}
        conversationId='C5'
      />
    );
    expect(screen.getByText('Sent there')).toBeInTheDocument();
  });

  describe('with Undo send on', () => {
    beforeEach(() => {
      jest.useFakeTimers();
      jest.mocked(invoke).mockResolvedValue(undefined as never);
    });
    afterEach(() => jest.useRealTimers());

    const pressSend = () =>
      fireEvent.click(
        screen.getByRole('button', { name: 'agent.proposal.send' })
      );
    const wait = (ms: number) =>
      act(async () => {
        jest.advanceTimersByTime(ms);
      });

    it('sends nothing when the user undoes within 5 s, and gives the card back', async () => {
      render(<ProposalRow entry={entryOf()} conversationId='U1' />, true);
      pressSend();
      expect(
        screen.getByText('agent.proposal.sendPending')
      ).toBeInTheDocument();
      await wait(4000);
      fireEvent.click(
        screen.getByRole('button', { name: 'agent.proposal.undo' })
      );
      await wait(10000);

      expect(sentTexts()).toEqual([]);
      expect(
        screen.getByRole('button', { name: 'agent.proposal.send' })
      ).toBeEnabled();
    });

    it('sends the message once after 5 s', async () => {
      render(<ProposalRow entry={entryOf()} conversationId='U2' />, true);
      pressSend();
      await wait(4999);
      expect(sentTexts()).toEqual([]);
      await wait(1);
      await wait(10000);
      expect(sentTexts()).toEqual(['Hello team']);
    });

    it('still sends once when the card leaves the screen during the undo time', async () => {
      const { unmount } = render(
        <ProposalRow entry={entryOf()} conversationId='U3' />,
        true
      );
      pressSend();
      unmount();
      await wait(10000);
      expect(sentTexts()).toEqual(['Hello team']);
    });
  });

  describe('Send later', () => {
    const buttonNames = () =>
      screen.getAllByRole('button').map(({ textContent }) => textContent);

    beforeEach(() => jest.mocked(invoke).mockResolvedValue(undefined as never));

    it('schedules the message for a time in the future only', async () => {
      const user = userEvent.setup();
      render(<ProposalRow entry={entryOf()} conversationId='C1' />);

      await user.click(
        screen.getByRole('button', { name: 'agent.proposal.sendLater' })
      );
      const field = screen.getByLabelText('agent.proposal.sendAt');
      fireEvent.change(field, { target: { value: '2020-01-01T10:00' } });
      await user.click(
        screen.getByRole('button', { name: 'agent.proposal.schedule' })
      );
      expect(screen.getByRole('alert')).toHaveTextContent(
        'agent.proposal.pastTime'
      );
      expect(invoke).not.toHaveBeenCalled();

      fireEvent.change(field, { target: { value: '2999-01-01T10:00' } });
      await user.click(
        screen.getByRole('button', { name: 'agent.proposal.schedule' })
      );
      expect(jest.mocked(invoke).mock.calls).toEqual([
        [
          'agent/schedule-proposal',
          'C1',
          'P1',
          'Hello team',
          new Date('2999-01-01T10:00').getTime(),
        ],
      ]);
    });

    it('shows a scheduled message with Change time and Cancel, which forgets the time', async () => {
      const user = userEvent.setup();
      render(
        <ProposalRow
          entry={entryOf({ status: 'scheduled', sendAt: 1 })}
          conversationId='C1'
        />
      );

      expect(screen.getByText('agent.proposal.scheduled')).toBeInTheDocument();
      expect(buttonNames()).toEqual([
        'agent.proposal.changeTime',
        'agent.proposal.cancel',
      ]);
      await user.click(
        screen.getByRole('button', { name: 'agent.proposal.cancel' })
      );
      expect(invoke).toHaveBeenCalledWith(
        'agent/schedule-proposal',
        'C1',
        'P1',
        'Hello team',
        null
      );
    });

    it('changes the time of a scheduled message, which waits until the new time is saved', async () => {
      const user = userEvent.setup();
      const sendAt = new Date('2999-01-01T10:00').getTime();
      render(
        <ProposalRow
          entry={entryOf({ status: 'scheduled', sendAt })}
          conversationId='C1'
        />
      );
      const click = (name: string) =>
        user.click(screen.getByRole('button', { name }));

      await click('agent.proposal.changeTime');
      const field = screen.getByLabelText('agent.proposal.sendAt');
      expect(field).toHaveValue('2999-01-01T10:00');
      expect(screen.getByText('agent.proposal.scheduled')).toBeInTheDocument();

      fireEvent.change(field, { target: { value: '2020-01-01T10:00' } });
      await click('agent.proposal.saveTime');
      expect(screen.getByRole('alert')).toHaveTextContent(
        'agent.proposal.pastTime'
      );
      await click('agent.proposal.leaveTime');
      expect(field).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'agent.proposal.changeTime' })
      ).toHaveFocus();
      expect(invoke).not.toHaveBeenCalled();

      await click('agent.proposal.changeTime');
      fireEvent.change(screen.getByLabelText('agent.proposal.sendAt'), {
        target: { value: '2999-01-02T10:00' },
      });
      await click('agent.proposal.saveTime');
      expect(jest.mocked(invoke).mock.calls).toEqual([
        [
          'agent/schedule-proposal',
          'C1',
          'P1',
          'Hello team',
          new Date('2999-01-02T10:00').getTime(),
        ],
      ]);
      expect(
        screen.queryByLabelText('agent.proposal.sendAt')
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'agent.proposal.changeTime' })
      ).toHaveFocus();
    });

    it.each([
      ['agent.proposal.inAnHour', '2026-12-21T11:07'],
      ['agent.proposal.tomorrow', '2026-12-22T10:07'],
    ])('offers %s', async (name, expected) => {
      const user = userEvent.setup();
      const now = jest
        .spyOn(Date, 'now')
        .mockReturnValue(new Date('2026-12-21T10:07:30').getTime());
      render(
        <ProposalRow
          entry={entryOf({
            status: 'scheduled',
            sendAt: new Date('2999-01-01T10:00').getTime(),
          })}
          conversationId='C1'
        />
      );

      await user.click(
        screen.getByRole('button', { name: 'agent.proposal.changeTime' })
      );
      await user.click(screen.getByRole('button', { name }));
      expect(screen.getByLabelText('agent.proposal.sendAt')).toHaveValue(
        expected
      );
      expect(invoke).not.toHaveBeenCalled();
      now.mockRestore();
    });

    it('closes an open picker when its switch goes off', async () => {
      const user = userEvent.setup();
      const { store } = render(
        <ProposalRow entry={entryOf()} conversationId='C1' />
      );
      await user.click(
        screen.getByRole('button', { name: 'agent.proposal.sendLater' })
      );

      act(() => {
        store.dispatch({
          type: AGENT_SETTINGS_CHANGED,
          payload: { sendLater: false },
        });
      });

      expect(
        screen.queryByLabelText('agent.proposal.sendAt')
      ).not.toBeInTheDocument();
      expect(buttonNames()).toContain('agent.proposal.send');
    });

    it('asks again when the time was missed', () => {
      render(
        <ProposalRow entry={entryOf({ sendAt: 1 })} conversationId='C1' />
      );

      expect(screen.getByRole('alert')).toHaveTextContent(
        'agent.proposal.missed'
      );
      expect(buttonNames()).toContain('agent.proposal.send');
    });

    it.each(['proposed', 'scheduled'] as const)(
      'with its switch off, a %s card is as before',
      (status) => {
        render(
          <ProposalRow
            entry={entryOf({ status, sendAt: 1 })}
            conversationId='C1'
          />,
          false,
          false
        );

        expect(buttonNames()).toEqual([
          'agent.proposal.send',
          'agent.proposal.edit',
          'agent.proposal.saveDraft',
          'agent.copy',
        ]);
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      }
    );
  });
});
