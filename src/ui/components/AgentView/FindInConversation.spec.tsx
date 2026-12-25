import type { AgentEntry } from '../../../agent/common';
import { MENU_BAR_FIND_IN_PAGE_CLICKED } from '../../actions';
import { act, fireEvent, renderWithStore, screen } from '../../test-utils';
import type { FindRequest } from './FindInConversation';
import { TranscriptLog } from './TranscriptLog';
import { findRanges, isFindForAgent } from './findInLog';

const listeners = new Set<() => void>();
jest.mock('../../../store', () => ({
  listen: (type: string, listener: () => void) => {
    if (type !== MENU_BAR_FIND_IN_PAGE_CLICKED) return () => undefined;
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { current?: number; total?: number }) =>
      key === 'findInPage.matchCount'
        ? `${options?.current}/${options?.total}`
        : key,
    i18n: { language: 'en' },
  }),
}));

jest.mock('../../../ipc/renderer', () => ({ invoke: jest.fn() }));

// shortcut: AgentMarkdown is mocked because its ESM-only parser fails here, upgrade when Jest transforms it.
jest.mock('./AgentMarkdown', () => ({
  AgentMarkdown: ({ text }: { text: string }) => <div>{text}</div>,
}));

const entry = (
  kind: AgentEntry['kind'],
  ref: string,
  text: string
): AgentEntry => ({ kind, ref, text, data: undefined, createdAt: 0 });

// The note before the thought folds into "Worked for" when the turn is done.
const entries = [
  entry('user', 'u1', 'Where is the Budget?'),
  entry('agent', 'a1', 'I look for the budget file.'),
  entry('thought', 't1', 'the budget can be in a thread'),
  entry('agent', 'a2', `${'line\n'.repeat(200)}The budget is in #finance.`),
];

const view = ({
  canFind = true,
  isShown = true,
  panel = 'side',
  shownEntries = entries,
  request = null,
  isListOver = false,
}: {
  canFind?: boolean;
  isShown?: boolean;
  /** Null for the agent window, which has no panel. */
  panel?: 'side' | 'full' | null;
  shownEntries?: AgentEntry[];
  request?: FindRequest | null;
  /** The conversation list over the conversation, as in the side panel. */
  isListOver?: boolean;
} = {}) => (
  <>
    <button>workspace</button>
    <div
      data-agent-panel={panel ?? undefined}
      tabIndex={-1}
      style={{
        height: 300,
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
      }}
    >
      <TranscriptLog
        conversationId='c1'
        workspaceUrl='https://chat.example.com/'
        onError={jest.fn()}
        entries={shownEntries}
        agent='claude'
        user={null}
        isWorking={false}
        respondingRequests={new Set()}
        onRespondToPermission={jest.fn()}
        onReply={jest.fn()}
        onEditPrompt={jest.fn()}
        canFind={canFind}
        isShown={isShown}
        findRequest={request}
      />
      <textarea aria-label='composer' />
      {isListOver && (
        <nav style={{ position: 'absolute', inset: 0, zIndex: 1 }} />
      )}
    </div>
  </>
);

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

const pressFind = async () => {
  const isUnhandled = fireEvent.keyDown(document.activeElement!, {
    key: 'f',
    ctrlKey: process.platform !== 'darwin',
    metaKey: process.platform === 'darwin',
  });
  await settle();
  return !isUnhandled;
};

const bar = () => screen.queryByPlaceholderText('agent.find.placeholder');

const find = async (query: string) => {
  fireEvent.change(bar()!, { target: { value: query } });
  await settle();
};

const markedRange = () =>
  [...(CSS.highlights.get('agent-find-current') ?? [])][0] as Range;

const isMarkInView = () => {
  const mark = markedRange().getBoundingClientRect();
  const log = screen.getByRole('log').getBoundingClientRect();
  // A folded row has a box too, but it is not visible.
  return (
    markedRange().startContainer.parentElement!.checkVisibility() &&
    mark.top >= log.top &&
    mark.bottom <= log.bottom
  );
};

const composer = () => screen.getByLabelText('composer');

describe('Find in conversation', () => {
  it('counts the matches in prompts and answers, and goes round them with Enter and Shift+Enter', async () => {
    renderWithStore(view());
    composer().focus();
    expect(await pressFind()).toBe(true);
    expect(bar()).toHaveFocus();

    await find('budget');
    // The thought is not a message.
    expect(screen.getByText('1/3')).toBeInTheDocument();
    expect(CSS.highlights.get('agent-find')?.size).toBe(3);
    expect(markedRange().toString()).toBe('Budget');
    expect(isMarkInView()).toBe(true);

    fireEvent.keyDown(bar()!, { key: 'Enter' });
    expect(screen.getByText('2/3')).toBeInTheDocument();
    // This one is in the folded work.
    expect(isMarkInView()).toBe(true);

    fireEvent.keyDown(bar()!, { key: 'Enter' });
    expect(screen.getByText('3/3')).toBeInTheDocument();
    expect(isMarkInView()).toBe(true);

    fireEvent.keyDown(bar()!, { key: 'Enter' });
    expect(screen.getByText('1/3')).toBeInTheDocument();
    fireEvent.keyDown(bar()!, { key: 'Enter', shiftKey: true });
    expect(screen.getByText('3/3')).toBeInTheDocument();
  });

  it('says when nothing matches, and Escape clears the marks and gives the focus back', async () => {
    renderWithStore(view());
    composer().focus();
    await pressFind();
    await find('budget');
    await find('invoice');
    expect(screen.getByText('findInPage.noMatches')).toBeInTheDocument();
    expect(CSS.highlights.size).toBe(0);

    await find('budget');
    fireEvent.keyDown(bar()!, { key: 'Escape' });
    expect(bar()).toBeNull();
    expect(CSS.highlights.size).toBe(0);
    expect(composer()).toHaveFocus();
  });

  it('counts an answer that comes while the bar is open, and stays on its match', async () => {
    const { rerender } = renderWithStore(view());
    composer().focus();
    await pressFind();
    await find('budget');
    const { scrollTop } = screen.getByRole('log');

    rerender(
      view({
        shownEntries: [
          ...entries,
          entry('user', 'u2', 'More'),
          entry('agent', 'a3', 'budget'),
        ],
      })
    );
    await settle();
    expect(screen.getByText('1/4')).toBeInTheDocument();
    expect(screen.getByRole('log').scrollTop).toBe(scrollTop);
  });

  it('starts with the words of the list search, also when the messages load later', async () => {
    const request = { conversationId: 'c1', term: 'budget' };
    const { rerender } = renderWithStore(view({ request, shownEntries: [] }));
    await settle();
    expect(bar()).toHaveValue('budget');
    expect(bar()).toHaveFocus();

    rerender(view({ request }));
    await settle();
    expect(screen.getByText('1/3')).toBeInTheDocument();
    expect(isMarkInView()).toBe(true);
  });

  it('leaves the keys to the workspace while the focus is there, except in the full view', async () => {
    const { rerender } = renderWithStore(view());
    screen.getByText('workspace').focus();
    expect(await pressFind()).toBe(false);
    act(() => listeners.forEach((listener) => listener()));
    await settle();
    expect(isFindForAgent()).toBe(false);
    expect(bar()).toBeNull();

    rerender(view({ panel: 'full' }));
    act(() => listeners.forEach((listener) => listener()));
    await settle();
    expect(bar()).toHaveFocus();
  });

  it('takes the keys in the agent window, but not the menu of the main window', async () => {
    renderWithStore(view({ panel: null }));
    act(() => listeners.forEach((listener) => listener()));
    await settle();
    expect(bar()).toBeNull();

    expect(await pressFind()).toBe(true);
    expect(bar()).toHaveFocus();
  });

  it('stays under the list that covers the conversation, and shows again after it', async () => {
    const { rerender } = renderWithStore(view());
    composer().focus();
    await pressFind();
    const box = bar()!.getBoundingClientRect();
    // A failed check on an element cannot leave the test window, so compare its tag.
    const atBar = () =>
      document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2
      )?.tagName;
    expect(atBar()).toBe('INPUT');

    rerender(view({ isListOver: true, isShown: false }));
    expect(atBar()).toBe('NAV');

    rerender(view());
    expect(atBar()).toBe('INPUT');
  });

  it.each([{ canFind: false }, { isShown: false }])(
    'does not take the keys with %p',
    async (props) => {
      renderWithStore(view({ ...props, panel: 'full' }));
      composer().focus();
      expect(await pressFind()).toBe(false);
      act(() => listeners.forEach((listener) => listener()));
      await settle();
      expect(isFindForAgent()).toBe(false);
      expect(bar()).toBeNull();
    }
  );
});

describe('findRanges', () => {
  it('finds words across formatting and line breaks, and takes the query as plain text', () => {
    const log = document.createElement('div');
    log.innerHTML =
      '<p data-agent-find-text>The <b>new</b>\nplan (v1.0)</p><p>new plan</p>';
    const found = (query: string) =>
      findRanges(log, query).map((range) => range.toString());

    expect(found('NEW plan')).toEqual(['new\nplan']);
    expect(found('(v1.0)')).toEqual(['(v1.0)']);
    expect(found('v1x0')).toEqual([]);
    expect(found('  ')).toEqual([]);
  });
});
