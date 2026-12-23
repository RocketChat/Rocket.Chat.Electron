import { readFileSync } from 'fs';

import { act, fireEvent, screen, waitFor } from '@testing-library/react';

import type { AgentEntry } from '../../../agent/common';
import { AGENT_SETTINGS_CHANGED } from '../../../agent/common';
import { renderWithStore } from '../../test-utils';
import { TranscriptLog } from './TranscriptLog';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}));

jest.mock('../../../ipc/renderer', () => ({
  invoke: jest.fn(() => Promise.resolve([])),
}));

jest.mock('electron', () => ({ clipboard: { writeText: jest.fn() } }));

beforeAll(() => {
  const style = document.createElement('style');
  style.textContent = readFileSync(
    require.resolve('@rocket.chat/fuselage/dist/fuselage.css'),
    'utf8'
  );
  document.head.append(style);
});

const filler = (name: string) =>
  Array.from({ length: 12 }, (_, index) => `${name} line ${index}.`).join(
    '\n\n'
  );

const entry = (
  kind: 'user' | 'agent',
  text: string,
  index: number
): AgentEntry => ({
  kind,
  ref: `entry:${index}`,
  text,
  data: undefined,
  createdAt: index,
});

const ENTRIES = [
  entry('user', 'The prompt of the user.', 1),
  entry(
    'agent',
    `Edge. The first sentence. The second sentence.\n\nThe next paragraph.\n\n${filler('First')}`,
    2
  ),
  entry('agent', `The other answer.\n\n${filler('Other')}\n\nThe end.`, 3),
];

const onReply = jest.fn();
const onStop = jest.fn();

const Panel = ({ conversationId }: { conversationId: string }) => (
  <div
    data-testid='panel'
    data-agent-panel='side'
    tabIndex={-1}
    style={{
      position: 'relative',
      display: 'flex',
      flexDirection: 'column',
      width: 360,
      height: 300,
      overflowX: 'auto',
    }}
  >
    <TranscriptLog
      conversationId={conversationId}
      workspaceUrl='https://chat.example.com/'
      onError={jest.fn()}
      entries={ENTRIES}
      agent='claude'
      user={null}
      isWorking
      respondingRequests={new Set()}
      onRespondToPermission={jest.fn()}
      onReply={onReply}
      onEditPrompt={jest.fn()}
    />
    <textarea aria-label='draft' defaultValue='A draft' onKeyDown={onStop} />
  </div>
);

const renderPanel = async () => {
  onReply.mockReset();
  // As the view does: the composer takes the focus.
  onReply.mockImplementation(() => screen.getByLabelText('draft').focus());
  onStop.mockReset();
  const view = renderWithStore(<Panel conversationId='one' />);
  await screen.findByText('The next paragraph.');
  screen.getByRole('log').scrollTop = 0;
  return view;
};

/** The text node that has the text, and the place of the text in it. */
const find = (text: string): [Text, number] => {
  const nodes = document.createTreeWalker(
    screen.getByRole('log'),
    NodeFilter.SHOW_TEXT
  );
  while (nodes.nextNode()) {
    const node = nodes.currentNode as Text;
    const index = node.data.indexOf(text);
    if (index >= 0) return [node, index];
  }
  throw new Error(`No text ${text}`);
};

const select = async (from: string, to = from) => {
  const [start, startOffset] = find(from);
  const [end, endOffset] = find(to);
  await act(async () => {
    window
      .getSelection()
      ?.setBaseAndExtent(start, startOffset, end, endOffset + to.length);
    // The browser reports a new selection in a later task.
    await settle();
  });
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const scrollTo = (top: number) =>
  act(async () => {
    const log = screen.getByRole('log');
    // The browser reports a scroll with the next frame, which can come late in a hidden window.
    const scrolled = new Promise((resolve) =>
      log.addEventListener('scroll', resolve, { once: true })
    );
    log.scrollTop = top;
    await scrolled;
  });

const control = () => screen.queryByRole('button', { name: 'agent.quote' });

const expectClearOfSelection = () => {
  const box = control()!.getBoundingClientRect();
  const log = screen.getByRole('log').getBoundingClientRect();
  expect(box.left).toBeGreaterThanOrEqual(log.left);
  expect(box.right).toBeLessThanOrEqual(log.right);
  expect(box.top).toBeGreaterThanOrEqual(log.top);
  expect(box.bottom).toBeLessThanOrEqual(log.bottom);
  const text = window.getSelection()!.getRangeAt(0).getBoundingClientRect();
  expect(box.top >= text.bottom || box.bottom <= text.top).toBe(true);
  const panel = screen.getByTestId('panel');
  expect(panel.scrollWidth).toBe(panel.clientWidth);
};

afterEach(() => window.getSelection()?.removeAllRanges());

describe('QuoteSelection', () => {
  it('quotes only the selected sentence and leaves the draft', async () => {
    await renderPanel();
    await select('The first sentence.');
    expectClearOfSelection();
    const text = window.getSelection()!.getRangeAt(0).getBoundingClientRect();
    expect(control()!.getBoundingClientRect().top - text.bottom).toBeLessThan(
      10
    );
    expect(window.getSelection()?.toString()).toBe('The first sentence.');

    fireEvent.click(control()!);
    expect(onReply.mock.calls).toEqual([['The first sentence.']]);
    expect(control()).toBeNull();
    expect(screen.getByLabelText('draft')).toHaveFocus();
    expect(screen.getByLabelText('draft')).toHaveValue('A draft');
  });

  it.each([
    ['over two answers', 'First line 11.', 'The other answer.'],
    ['in a prompt', 'The prompt', 'The prompt'],
    ['from a prompt to an answer', 'The prompt', 'The first'],
  ])('shows nothing for a selection %s', async (_name, from, to) => {
    await renderPanel();
    await select('The first sentence.');
    expect(control()).not.toBeNull();
    await select(from, to);
    expect(control()).toBeNull();
  });

  it('stays in the log at its left edge and at its end', async () => {
    await renderPanel();
    await select('Edge');
    expectClearOfSelection();
    await scrollTo(100_000);
    expect(control()).toBeNull();
    await select('The end.');
    expectClearOfSelection();
  });

  it('is under the paragraph that a triple click selects', async () => {
    await renderPanel();
    const [start] = find('Edge.');
    const [next] = find('The next');
    await act(async () => {
      window.getSelection()?.setBaseAndExtent(start, 0, next, 0);
      await settle();
    });
    const paragraph = start.parentElement!.getBoundingClientRect();
    const { top } = control()!.getBoundingClientRect();
    expect(top).toBeGreaterThanOrEqual(paragraph.bottom);
    expect(top - paragraph.bottom).toBeLessThan(10);
  });

  it('goes away while the selection is out of view and when it is cleared', async () => {
    await renderPanel();
    await select('The first sentence.');
    await scrollTo(400);
    expect(control()).toBeNull();
    await scrollTo(0);
    expect(control()).not.toBeNull();
    await act(async () => {
      window.getSelection()?.removeAllRanges();
      await settle();
    });
    expect(control()).toBeNull();
  });

  it('goes away when the conversation changes', async () => {
    const { rerender } = await renderPanel();
    await select('The first sentence.');
    expect(control()).not.toBeNull();
    rerender(<Panel conversationId='two' />);
    expect(control()).toBeNull();
  });

  it('waits for the end of a drag', async () => {
    await renderPanel();
    fireEvent.pointerDown(find('The first')[0].parentElement!, { button: 0 });
    await select('The first sentence.');
    expect(control()).toBeNull();
    fireEvent.pointerUp(document.body);
    expect(control()).not.toBeNull();
  });

  it('takes the focus with Tab, and keeps the selection', async () => {
    await renderPanel();
    await select('The first sentence.');
    fireEvent.keyDown(document.body, { key: 'Tab' });
    expect(control()).toHaveFocus();
    await act(settle);
    expect(window.getSelection()?.toString()).toBe('The first sentence.');

    fireEvent.keyDown(control()!, { key: 'Escape' });
    expect(control()).toBeNull();
    expect(screen.getByTestId('panel')).toHaveFocus();
    expect(window.getSelection()?.toString()).toBe('The first sentence.');
  });

  it('takes only the Escape that closes it', async () => {
    await renderPanel();
    await select('The first sentence.');
    const draft = screen.getByLabelText('draft');
    fireEvent.keyDown(draft, { key: 'Escape' });
    expect(control()).toBeNull();
    expect(onStop).not.toHaveBeenCalled();
    fireEvent.keyDown(draft, { key: 'Escape' });
    expect(onStop).toHaveBeenCalledTimes(1);

    await select('The second sentence.');
    await scrollTo(400);
    fireEvent.keyDown(draft, { key: 'Escape' });
    expect(onStop).toHaveBeenCalledTimes(2);
  });

  it('shows nothing when the switch is off', async () => {
    const { store } = await renderPanel();
    await select('The first sentence.');
    await waitFor(() => expect(control()).not.toBeNull());
    act(() => {
      store.dispatch({
        type: AGENT_SETTINGS_CHANGED,
        payload: { quoteSelection: false },
      });
    });
    await select('The second sentence.');
    expect(control()).toBeNull();
  });
});
