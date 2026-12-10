import { fireEvent, render, screen } from '@testing-library/react';

import type { AgentEntry } from '../../../agent/common';
import { TranscriptLog } from './TranscriptLog';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

jest.mock('../../../ipc/renderer', () => ({ invoke: jest.fn() }));

// shortcut: AgentMarkdown is mocked because its ESM-only parser fails here, upgrade when Jest transforms it.
jest.mock('./AgentMarkdown', () => ({ AgentMarkdown: () => null }));

const JUMP = 'agent.jumpToLatest';

// A fixed-height frame makes the log scroll, and the child makes it tall.
const renderLog = (contentHeight: number) => {
  const view = (height: number) => (
    <div style={{ height: 300, display: 'flex', flexDirection: 'column' }}>
      <TranscriptLog
        conversationId='conversation'
        entries={[]}
        agent='claude'
        user={null}
        isWorking={false}
        respondingRequests={new Set()}
        onRespondToPermission={jest.fn()}
        onReply={jest.fn()}
      >
        <div style={{ height }} />
      </TranscriptLog>
    </div>
  );
  const result = render(view(contentHeight));
  return {
    ...result,
    rerenderContent: (height: number) => result.rerender(view(height)),
  };
};

describe('TranscriptLog jump to latest', () => {
  it('shows the control only while the reader is above the end, and a click returns to the end', () => {
    const { rerenderContent } = renderLog(1000);
    const log = screen.getByRole('log');
    const bottom = () => log.scrollHeight - log.clientHeight;

    // The log opens at the end and follows the stream.
    expect(log.scrollTop).toBe(bottom());
    expect(screen.queryByRole('button', { name: JUMP })).toBeNull();

    log.scrollTop = 0;
    fireEvent.scroll(log);
    const jump = screen.getByRole('button', { name: JUMP });

    // A stream that grows while the reader is up leaves the view where it is.
    rerenderContent(1200);
    expect(log.scrollTop).toBe(0);
    expect(screen.getByRole('button', { name: JUMP })).toBe(jump);

    fireEvent.click(jump);
    expect(log.scrollTop).toBe(bottom());
    expect(screen.queryByRole('button', { name: JUMP })).toBeNull();
  });

  it('hides the control when the reader scrolls back to the end', () => {
    renderLog(1000);
    const log = screen.getByRole('log');

    log.scrollTop = 0;
    fireEvent.scroll(log);
    expect(screen.getByRole('button', { name: JUMP })).toBeTruthy();

    log.scrollTop = log.scrollHeight - log.clientHeight;
    fireEvent.scroll(log);
    expect(screen.queryByRole('button', { name: JUMP })).toBeNull();
  });
});

describe('TranscriptLog rows', () => {
  const entry = (
    kind: AgentEntry['kind'],
    ref: string,
    data: unknown = undefined
  ): AgentEntry => ({ kind, ref, text: ref, data, createdAt: 0 });
  // The two thoughts fold away when the turn ends, so the proposal moves up.
  const entries = [
    entry('user', 'u1'),
    entry('thought', 't1'),
    entry('thought', 't2'),
    entry('proposal', 'proposal:P1', {
      status: 'proposed',
      rid: 'GENERAL',
      room: { name: 'general', slug: 'general', type: 'c' },
      text: 'Hello team',
      messageId: 'M1',
    }),
    entry('agent', 'a1'),
  ];
  const view = (isWorking: boolean) => (
    <TranscriptLog
      conversationId='conversation'
      entries={entries}
      agent='claude'
      user={null}
      isWorking={isWorking}
      respondingRequests={new Set()}
      onRespondToPermission={jest.fn()}
      onReply={jest.fn()}
    />
  );

  it('keeps the edit of a proposal when the turn ends and its work folds', () => {
    const { container, rerender } = render(view(true));
    fireEvent.click(
      screen.getByRole('button', { name: 'agent.proposal.edit' })
    );
    fireEvent.change(
      screen.getByRole('textbox', { name: 'agent.proposal.edit' }),
      { target: { value: 'Hello everyone' } }
    );

    rerender(view(false));

    expect(container.querySelector('[data-turn-work]')).not.toBeNull();
    expect(
      screen.getByRole('textbox', { name: 'agent.proposal.edit' })
    ).toHaveValue('Hello everyone');
  });
});
