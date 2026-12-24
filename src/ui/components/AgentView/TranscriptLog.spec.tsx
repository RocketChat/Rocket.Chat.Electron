import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';

import type { AgentEntry, AgentErrorKind } from '../../../agent/common';
import { AGENT_SETTINGS_CHANGED } from '../../../agent/common';
import { renderWithStore } from '../../test-utils';
import { CanEditPromptContext } from './EditPromptAction';
import { TranscriptLog } from './TranscriptLog';
import type * as TranscriptMessageModule from './layout/TranscriptMessage';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { from?: string; to?: string }) =>
      key === 'agent.note.modelChanged'
        ? `Model changed from ${options?.from} to ${options?.to}`
        : key,
    i18n: { language: 'en' },
  }),
}));

jest.mock('../../../ipc/renderer', () => ({ invoke: jest.fn() }));

// shortcut: AgentMarkdown is mocked because its ESM-only parser fails here, upgrade when Jest transforms it.
jest.mock('./AgentMarkdown', () => ({ AgentMarkdown: () => null }));

let mockMessageRenders = 0;
jest.mock('./layout/TranscriptMessage', () => {
  const { TranscriptMessage } = jest.requireActual<
    typeof TranscriptMessageModule
  >('./layout/TranscriptMessage');
  return {
    TranscriptMessage: (props: ComponentProps<typeof TranscriptMessage>) => {
      mockMessageRenders += 1;
      return <TranscriptMessage {...props} />;
    },
  };
});

const JUMP = 'agent.jumpToLatest';

// A fixed-height frame makes the log scroll, and the child makes it tall.
const renderLog = (contentHeight: number) => {
  const view = (height: number, frame = 300) => (
    <div style={{ height: frame, display: 'flex', flexDirection: 'column' }}>
      <TranscriptLog
        conversationId='conversation'
        workspaceUrl='https://chat.example.com/'
        onError={jest.fn()}
        entries={[]}
        agent='claude'
        user={null}
        isWorking={false}
        respondingRequests={new Set()}
        onRespondToPermission={jest.fn()}
        onReply={jest.fn()}
        onEditPrompt={jest.fn()}
      >
        <div data-content style={{ height }} />
      </TranscriptLog>
    </div>
  );
  const result = renderWithStore(view(contentHeight));
  return {
    ...result,
    rerenderContent: (height: number) => result.rerender(view(height)),
    resizeFrame: (frame: number) => result.rerender(view(contentHeight, frame)),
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

  it.each([
    ['holds the view', undefined],
    ['follows the stream', false],
  ])(
    '%s while text of the log is selected and quoteSelection is %s',
    (_name, quoteSelection) => {
      const { store, rerenderContent } = renderLog(1000);
      act(() => {
        store.dispatch({
          type: AGENT_SETTINGS_CHANGED,
          payload: { quoteSelection },
        });
      });
      const log = screen.getByRole('log');
      const bottom = () => log.scrollHeight - log.clientHeight;
      const start = log.scrollTop;
      const text = document.createTextNode('selected');
      log.querySelector('[data-content]')?.append(text);
      window.getSelection()?.selectAllChildren(text.parentElement as Element);

      rerenderContent(1200);
      if (quoteSelection === false) {
        expect(log.scrollTop).toBe(bottom());
        window.getSelection()?.removeAllRanges();
        return;
      }
      expect(log.scrollTop).toBe(start);

      // The control goes to the end, and the stream is followed again.
      fireEvent.click(screen.getByRole('button', { name: JUMP }));
      expect(log.scrollTop).toBe(bottom());
      rerenderContent(1400);
      expect(log.scrollTop).toBe(bottom());

      // The view also follows again when the selection goes away.
      window.getSelection()?.selectAllChildren(text.parentElement as Element);
      rerenderContent(1600);
      expect(log.scrollTop).not.toBe(bottom());
      window.getSelection()?.removeAllRanges();
      rerenderContent(1800);
      expect(log.scrollTop).toBe(bottom());
    }
  );

  it('keeps the end in view when the log gets smaller, unless the reader scrolled up', async () => {
    const { resizeFrame } = renderLog(1000);
    const log = screen.getByRole('log');

    resizeFrame(200);
    // The scroll event of a resize can come before the log knows its new height.
    fireEvent.scroll(log);
    await waitFor(() =>
      expect(log.scrollTop).toBe(log.scrollHeight - log.clientHeight)
    );

    log.scrollTop = 0;
    fireEvent.scroll(log);
    resizeFrame(100);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(log.scrollTop).toBe(0);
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
      workspaceUrl='https://chat.example.com/'
      onError={jest.fn()}
      entries={entries}
      agent='claude'
      user={null}
      isWorking={isWorking}
      respondingRequests={new Set()}
      onRespondToPermission={jest.fn()}
      onReply={jest.fn()}
      onEditPrompt={jest.fn()}
    />
  );

  it('keeps the edit of a proposal when the turn ends and its work folds', () => {
    const { container, rerender } = renderWithStore(view(true));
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

describe('TranscriptLog notes', () => {
  it('shows a note as a line of its own, with no message around it', () => {
    mockMessageRenders = 0;
    renderWithStore(
      <TranscriptLog
        conversationId='conversation'
        workspaceUrl='https://chat.example.com/'
        onError={jest.fn()}
        entries={[
          {
            kind: 'note',
            ref: 'note:model:1',
            text: '',
            data: { type: 'modelChanged', from: 'Sonnet', to: 'Opus' },
            createdAt: 0,
          },
          {
            kind: 'note',
            ref: 'note:stopped:1',
            text: '',
            data: { type: 'stopped' },
            createdAt: 1,
          },
          {
            kind: 'note',
            ref: 'note:stopped:2',
            text: '',
            data: { type: 'stopped', sentNow: 'second' },
            createdAt: 2,
          },
        ]}
        agent='claude'
        user={null}
        isWorking={false}
        respondingRequests={new Set()}
        onRespondToPermission={jest.fn()}
        onReply={jest.fn()}
        onEditPrompt={jest.fn()}
      />
    );

    expect(
      screen.getByTitle('Model changed from Sonnet to Opus')
    ).toBeInTheDocument();
    expect(screen.getByText('agent.note.stopped')).toBeInTheDocument();
    expect(screen.getByText('agent.note.stoppedToSend')).toBeInTheDocument();
    expect(mockMessageRenders).toBe(0);
  });

  it('shortens the old model name, not the new one, in a model change note', () => {
    const from = 'Personal / OpenCode / DeepSeek V4.1 Flash Free';
    renderWithStore(
      <TranscriptLog
        conversationId='conversation'
        workspaceUrl='https://chat.example.com/'
        onError={jest.fn()}
        entries={[
          {
            kind: 'note',
            ref: 'note:model:1',
            text: '',
            data: { type: 'modelChanged', from, to: 'Opus 5.5' },
            createdAt: 0,
          },
        ]}
        agent='claude'
        user={null}
        isWorking={false}
        respondingRequests={new Set()}
        onRespondToPermission={jest.fn()}
        onReply={jest.fn()}
        onEditPrompt={jest.fn()}
      />
    );

    expect(screen.getByText('Opus 5.5')).toHaveStyle({ flexShrink: '0' });
    expect(screen.getByText(from)).toHaveStyle({
      minWidth: '0',
      textOverflow: 'ellipsis',
    });
    expect(
      screen.getByTitle(`Model changed from ${from} to Opus 5.5`)
    ).toBeInTheDocument();
  });

  const cut: AgentEntry = {
    kind: 'note',
    ref: 'note:interrupted:1',
    text: '',
    data: { type: 'interrupted' },
    createdAt: 1,
  };
  const later: AgentEntry = {
    kind: 'user',
    ref: 'user:2',
    text: 'Next',
    data: undefined,
    createdAt: 2,
  };
  const cutView = (
    entries: AgentEntry[],
    onContinue?: () => void,
    isWorking = false,
    onDismiss?: () => void
  ) => (
    <TranscriptLog
      conversationId='conversation'
      workspaceUrl='https://chat.example.com/'
      onError={jest.fn()}
      entries={entries}
      agent='claude'
      user={null}
      isWorking={isWorking}
      respondingRequests={new Set()}
      onRespondToPermission={jest.fn()}
      onReply={jest.fn()}
      onEditPrompt={jest.fn()}
      onContinue={onContinue}
      onDismiss={onDismiss}
    />
  );
  const CONTINUE = { name: 'agent.note.continue' };
  const DISMISS = { name: 'agent.note.dismiss' };

  it('offers Continue and Dismiss on a notice for the last turn that the app cut', () => {
    const onContinue = jest.fn();
    const onDismiss = jest.fn();
    const { rerender } = renderWithStore(
      cutView([cut], onContinue, false, onDismiss)
    );

    expect(screen.getByText('agent.note.interrupted')).toBeInTheDocument();
    // A notice that says what its actions do, not a divider like a date.
    expect(screen.getByText('agent.note.continueHint')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', CONTINUE));
    expect(onContinue).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', DISMISS));
    expect(onDismiss).toHaveBeenCalledTimes(1);

    // Not while a turn runs, and not once the conversation went on.
    rerender(cutView([cut], onContinue, true));
    expect(screen.queryByRole('button', CONTINUE)).toBeNull();
    rerender(cutView([cut, later], onContinue));
    expect(screen.queryByRole('button', CONTINUE)).toBeNull();
  });

  it('marks where the context was cleared, and offers no Continue after it', () => {
    const cleared: AgentEntry = {
      ...cut,
      ref: 'note:contextCleared:1',
      data: { type: 'contextCleared' },
    };
    renderWithStore(cutView([cut, cleared], jest.fn(), true, jest.fn()));

    expect(screen.getByText('agent.note.contextCleared')).toBeInTheDocument();
    expect(screen.queryByRole('button', CONTINUE)).toBeNull();
  });

  it('says that the app continued the cut answer by itself', () => {
    const resumed: AgentEntry = {
      ...cut,
      ref: 'note:resumed:1',
      data: { type: 'resumed' },
    };
    renderWithStore(cutView([cut, resumed], jest.fn(), true, jest.fn()));

    expect(screen.getByText('agent.note.resumed')).toBeInTheDocument();
    expect(screen.queryByRole('button', CONTINUE)).toBeNull();
  });

  it('shows the cut turn as history only when the switch is off or the user dismissed it', () => {
    renderWithStore(cutView([cut]));

    expect(screen.getByText('agent.note.interrupted')).toBeInTheDocument();
    expect(screen.queryByText('agent.note.continueHint')).toBeNull();
    expect(screen.queryByRole('button', CONTINUE)).toBeNull();
    expect(screen.queryByRole('button', DISMISS)).toBeNull();
  });
});

describe('TranscriptLog failed answer', () => {
  const RETRY = { name: 'agent.error.retry' };
  const CHOOSE_MODEL = { name: 'agent.error.chooseModel' };
  const prompt = (ref: string, data: unknown = null): AgentEntry => ({
    kind: 'user',
    ref,
    text: 'Hi',
    data,
    createdAt: 1,
  });
  const failure = (ref: string, errorKind: AgentErrorKind): AgentEntry => ({
    kind: 'error',
    ref,
    text: 'raw text',
    data: { errorKind },
    createdAt: 2,
  });
  const onRetry = jest.fn();
  const onChooseModel = jest.fn();
  const failedView = (
    entries: AgentEntry[],
    { isWorking = false, isOn = true } = {}
  ) => (
    <TranscriptLog
      conversationId='conversation'
      workspaceUrl='https://chat.example.com/'
      onError={jest.fn()}
      entries={entries}
      agent='claude'
      user={null}
      isWorking={isWorking}
      respondingRequests={new Set()}
      onRespondToPermission={jest.fn()}
      onReply={jest.fn()}
      onEditPrompt={jest.fn()}
      onRetry={isOn ? onRetry : undefined}
      onChooseModel={onChooseModel}
    />
  );

  beforeEach(() => jest.clearAllMocks());

  it.each(['network', 'rateLimit', 'other', 'model'] as const)(
    'offers Try again after a failure of kind %s',
    (kind) => {
      renderWithStore(failedView([prompt('user:1'), failure('e1', kind)]));

      fireEvent.click(screen.getByRole('button', RETRY));
      expect(onRetry).toHaveBeenCalledTimes(1);
      expect(screen.queryAllByRole('button', CHOOSE_MODEL)).toHaveLength(
        kind === 'model' ? 1 : 0
      );
    }
  );

  it('opens the model menu after a model failure', () => {
    renderWithStore(failedView([prompt('user:1'), failure('e1', 'model')]));
    fireEvent.click(screen.getByRole('button', CHOOSE_MODEL));
    expect(onChooseModel).toHaveBeenCalledTimes(1);
  });

  it.each(['login', 'folder', 'tooLong', 'workspace', 'notice'] as const)(
    'offers nothing for kind %s, which the same prompt cannot get past',
    (kind) => {
      renderWithStore(failedView([prompt('user:1'), failure('e1', kind)]));
      expect(screen.queryByRole('button', RETRY)).toBeNull();
    }
  );

  it('offers it only on the last failure, when no turn runs', () => {
    const first = [prompt('user:1'), failure('e1', 'other')];
    const { rerender } = renderWithStore(
      failedView([...first, prompt('user:2'), failure('e2', 'other')])
    );
    expect(screen.getAllByRole('button', RETRY)).toHaveLength(1);

    rerender(failedView([...first, prompt('user:2')]));
    expect(screen.queryByRole('button', RETRY)).toBeNull();
    rerender(failedView(first, { isWorking: true }));
    expect(screen.queryByRole('button', RETRY)).toBeNull();
  });

  it('offers nothing for a run that the app started, or with the switch off', () => {
    const failed = failure('e1', 'other');
    const { rerender } = renderWithStore(
      failedView([prompt('user:1', { unattended: true }), failed])
    );
    expect(screen.queryByRole('button', RETRY)).toBeNull();

    rerender(failedView([prompt('user:1'), failed], { isOn: false }));
    expect(screen.getByText('agent.error.other')).toBeInTheDocument();
    expect(screen.queryByRole('button', RETRY)).toBeNull();
  });
});

describe('TranscriptLog mentions in a prompt', () => {
  const entry: AgentEntry = {
    kind: 'user',
    ref: 'user:1',
    text: 'Ask @ana.b in #general-2',
    data: {
      mentions: [
        { kind: 'user', id: 'a', username: 'ana.b', name: 'Ana Braga' },
        {
          kind: 'room',
          id: 'r',
          name: 'general-2',
          fname: 'General',
          type: 'c',
        },
      ],
    },
    createdAt: 0,
  };

  it.each([
    [true, 'Ask Ana Braga in General'],
    [false, 'Ask ana.b in General'],
  ])(
    'names people as the workspace does (full names: %s)',
    (realNames, shown) => {
      renderWithStore(
        <TranscriptLog
          conversationId='conversation'
          workspaceUrl='https://chat.example.com/'
          onError={jest.fn()}
          entries={[entry]}
          agent='claude'
          user={{ username: 'jean', avatar: null, realNames }}
          isWorking={false}
          respondingRequests={new Set()}
          onRespondToPermission={jest.fn()}
          onReply={jest.fn()}
          onEditPrompt={jest.fn()}
        />
      );
      expect(screen.getByRole('log').textContent).toContain(shown);
    }
  );
});

describe('TranscriptLog edit of a prompt', () => {
  const prompt = (text: string, createdAt: number): AgentEntry => ({
    kind: 'user',
    ref: `user:${text}`,
    text,
    data: undefined,
    createdAt,
  });

  it.each([
    ['the agent works', true, true],
    ['the composer holds a draft', false, false],
  ])('is off while %s', (_, isWorking, canEditPrompt) => {
    renderWithStore(
      <CanEditPromptContext.Provider value={canEditPrompt}>
        <TranscriptLog
          conversationId='conversation'
          workspaceUrl='https://chat.example.com/'
          onError={jest.fn()}
          entries={[prompt('first', 0)]}
          agent='claude'
          user={null}
          isWorking={isWorking}
          respondingRequests={new Set()}
          onRespondToPermission={jest.fn()}
          onReply={jest.fn()}
          onEditPrompt={jest.fn()}
        />
      </CanEditPromptContext.Provider>
    );
    const edit = screen.getByRole<HTMLButtonElement>('button', {
      name: 'agent.editPrompt',
    });
    expect(edit.disabled).toBe(true);
  });

  it('offers it on the last prompt only', () => {
    const onEditPrompt = jest.fn();
    const entries = [prompt('first', 0), prompt('second', 1)];
    renderWithStore(
      <TranscriptLog
        conversationId='conversation'
        workspaceUrl='https://chat.example.com/'
        onError={jest.fn()}
        entries={entries}
        agent='claude'
        user={null}
        isWorking={false}
        respondingRequests={new Set()}
        onRespondToPermission={jest.fn()}
        onReply={jest.fn()}
        onEditPrompt={onEditPrompt}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'agent.editPrompt' }));
    expect(onEditPrompt).toHaveBeenCalledWith(entries[1]);
  });

  it('turns off when a draft starts, and renders no message again', () => {
    const props = {
      conversationId: 'conversation',
      workspaceUrl: 'https://chat.example.com/',
      onError: jest.fn(),
      entries: [prompt('first', 0), prompt('second', 1)],
      agent: 'claude' as const,
      user: null,
      isWorking: false,
      respondingRequests: new Set<string>(),
      onRespondToPermission: jest.fn(),
      onReply: jest.fn(),
      onEditPrompt: jest.fn(),
    };
    const view = (canEditPrompt: boolean) => (
      <CanEditPromptContext.Provider value={canEditPrompt}>
        <TranscriptLog {...props} />
      </CanEditPromptContext.Provider>
    );
    const { rerender } = renderWithStore(view(true));
    expect(mockMessageRenders).toBeGreaterThan(0);
    mockMessageRenders = 0;

    rerender(view(false));

    expect(
      screen.getByRole('button', { name: 'agent.editPrompt' })
    ).toBeDisabled();
    expect(mockMessageRenders).toBe(0);
  });
});
