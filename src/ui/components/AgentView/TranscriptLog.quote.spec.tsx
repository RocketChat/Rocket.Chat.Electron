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

// Fuselage makes the toolbar and the icons unselectable, which decides what a selection's text has.
beforeAll(() => {
  const style = document.createElement('style');
  style.textContent = readFileSync(
    require.resolve('@rocket.chat/fuselage/dist/fuselage.css'),
    'utf8'
  );
  document.head.append(style);
});

const FIRST = [
  'The *first* paragraph.',
  '',
  '- one',
  '- two',
  '- three',
  '',
  '```js',
  'if (ready) {',
  '  start();',
  '}',
  '```',
  '',
  'The last paragraph.',
].join('\n');
const SECOND = 'The second answer.';

const answer = (text: string, index: number): AgentEntry => ({
  kind: 'agent',
  ref: `answer:${index}`,
  text,
  data: undefined,
  createdAt: index,
});

const renderAnswers = async (quoteSelection?: boolean) => {
  const onReply = jest.fn();
  const { store, container } = renderWithStore(
    <TranscriptLog
      conversationId='conversation'
      workspaceUrl='https://chat.example.com/'
      onError={jest.fn()}
      entries={[answer(FIRST, 1), answer(SECOND, 2)]}
      agent='claude'
      user={null}
      isWorking={false}
      respondingRequests={new Set()}
      onRespondToPermission={jest.fn()}
      onReply={onReply}
      onEditPrompt={jest.fn()}
    />
  );
  act(() => {
    store.dispatch({
      type: AGENT_SETTINGS_CHANGED,
      payload: { quoteSelection },
    });
  });
  // The code block shows once its highlighter is loaded.
  await waitFor(() =>
    expect(container.querySelector('pre code')).not.toBeNull()
  );
  return onReply;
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

const select = (from: string, to: string) => {
  const [start, startOffset] = find(from);
  const [end, endOffset] = find(to);
  window
    .getSelection()
    ?.setBaseAndExtent(start, startOffset, end, endOffset + to.length);
};

const reply = (index = 0) =>
  fireEvent.click(
    // The toolbar shows only under the pointer or the focus.
    screen.getAllByRole('button', { name: 'agent.reply', hidden: true })[index]
  );

afterEach(() => window.getSelection()?.removeAllRanges());

describe('TranscriptLog reply with a selection', () => {
  it.each([
    ['a part of a line', 'last par', 'last paragraph', 'last paragraph'],
    ['the items of a list', 'one', 'three', 'one\ntwo\nthree'],
    [
      'the lines of a code block, with their indent',
      'if',
      '}',
      'if (ready) {\n  start();\n}',
    ],
    ['a list item and a code line', 'three', 'if', /^three\n+if$/],
  ])('quotes %s', async (_name, from, to, quote) => {
    const onReply = await renderAnswers();
    select(from, to);
    reply();
    expect(onReply).toHaveBeenCalledTimes(1);
    expect(onReply).toHaveBeenCalledWith(
      typeof quote === 'string' ? quote : expect.stringMatching(quote)
    );
  });

  it('quotes the last paragraph when a triple click ends its range in the next message', async () => {
    const onReply = await renderAnswers();
    const [start] = find('The last');
    const next = find('The second')[0].parentElement as HTMLElement;
    window.getSelection()?.setBaseAndExtent(start, 0, next, 0);
    reply();
    expect(onReply).toHaveBeenCalledWith('The last paragraph.');
  });

  it('quotes the whole answer with no selection', async () => {
    const onReply = await renderAnswers();
    reply();
    expect(onReply).toHaveBeenCalledWith(FIRST);
  });

  it('quotes the whole answer when the selection leaves it or is in another one', async () => {
    const onReply = await renderAnswers();
    select('last', 'second');
    reply(0);
    reply(1);
    select('last par', 'last paragraph');
    reply(1);
    expect(onReply.mock.calls).toEqual([[FIRST], [SECOND], [SECOND]]);
  });

  it('quotes the whole answer when the switch is off', async () => {
    const onReply = await renderAnswers(false);
    select('one', 'two');
    reply();
    expect(onReply).toHaveBeenCalledWith(FIRST);
  });
});
