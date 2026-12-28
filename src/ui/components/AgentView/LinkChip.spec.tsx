import { readFileSync } from 'fs';

import type { ComponentProps } from 'react';

import type { AgentEntry } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import {
  act,
  cleanup,
  fireEvent,
  renderWithStore,
  screen,
  waitFor,
} from '../../test-utils';
import { LinkChip } from './LinkChip';
import { UserRow } from './UserRow';
import { ConversationWorkspaceContext } from './workspaceLinks';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { room?: string }) =>
      options?.room ? `${key} ${options.room}` : key,
  }),
}));

jest.mock('../../../ipc/renderer', () => ({ invoke: jest.fn() }));

const WORKSPACE = 'https://chat.example.com/';
const FALLBACK = 'agent.linkChip.message #general';

// The read of a message stays for the run, so each test has a link of its own.
let messages = 0;
const nextLink = () => {
  messages += 1;
  return `${WORKSPACE}channel/general?msg=M${messages}`;
};

const state = (userId: string | null = 'U') =>
  ({
    servers: [
      {
        url: WORKSPACE,
        title: 'Chat',
        ...(userId && { agentCredentials: { userId } }),
      },
    ],
  }) as never;

const render = (
  props: Partial<ComponentProps<typeof LinkChip>> & { link: string },
  userId?: string | null
) =>
  renderWithStore(<LinkChip workspaceUrl={WORKSPACE} {...props} />, {
    preloadedState: state(userId),
  });

const answerWith = (preview: unknown) =>
  jest
    .mocked(invoke)
    .mockImplementation((() => Promise.resolve(preview)) as never);

const reads = () =>
  jest
    .mocked(invoke)
    .mock.calls.filter(([channel]) => channel === 'agent/message-preview');

const ana = { author: 'Ana Souza', username: 'ana.b' };

describe('LinkChip', () => {
  beforeEach(() => jest.mocked(invoke).mockReset());

  it('shows the author and the first words, with the whole text and the room in the tooltip', async () => {
    const link = nextLink();
    const rest = 'word '.repeat(80).trim();
    answerWith({ ...ana, text: `**Are** you there? ${rest}` });
    const onRemove = jest.fn();
    render({ link, onRemove });

    // The words come later, and the chip is usable before.
    expect(screen.getByText(FALLBACK)).toBeInTheDocument();
    expect(await screen.findByText('Ana Souza:')).toBeInTheDocument();
    expect(screen.getByText(/^Are you there\? word/)).toBeInTheDocument();
    const chip = screen.getByRole('button', {
      name: /^agent\.removeLink: Ana Souza: Are you there\?/,
    });
    expect(chip).toHaveAttribute(
      'title',
      `agent.removeLink: Ana Souza (@ana.b) · #general\n**Are** you there? ${rest}`
    );
    expect(chip).not.toHaveTextContent('https://');
    fireEvent.click(chip);
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(reads()).toEqual([['agent/message-preview', WORKSPACE, link]]);
  });

  it('stays on one line in the narrow panel, with both the author and the words in sight', async () => {
    const style = document.createElement('style');
    style.textContent = readFileSync(
      require.resolve('@rocket.chat/fuselage/dist/fuselage.css'),
      'utf8'
    );
    document.head.append(style);
    answerWith({
      author: 'Maria Fernanda de Oliveira Santos Albuquerque',
      username: 'maria',
      text: 'Can you check the release notes before noon? '.repeat(3),
    });
    // As in the composer of a 360 px panel.
    renderWithStore(
      <div style={{ width: 312, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
        <LinkChip link={nextLink()} workspaceUrl={WORKSPACE} />
      </div>,
      { preloadedState: state() }
    );

    const author = await screen.findByText(/^Maria Fernanda/);
    const words = screen.getByText(/^Can you check/);
    const chip = screen.getByRole('button');
    expect(chip.getBoundingClientRect().width).toBeLessThanOrEqual(312);
    expect(author.getBoundingClientRect().width).toBeGreaterThan(80);
    expect(words.getBoundingClientRect().width).toBeGreaterThan(80);
    expect(words.scrollWidth).toBeGreaterThan(words.clientWidth);
    expect(words.getBoundingClientRect().top).toBeCloseTo(
      author.getBoundingClientRect().top,
      0
    );
    expect(chip.getBoundingClientRect().height).toBe(28);
    style.remove();
  });

  it('shows the markup of a message as text', async () => {
    answerWith({ ...ana, text: '<img src=x onerror=alert(1)> <b>hi</b>' });
    render({ link: nextLink() });

    expect(
      await screen.findByText('<img src=x onerror=alert(1)> <b>hi</b>')
    ).toBeInTheDocument();
    expect(screen.getByRole('button').querySelector('img, b, a')).toBeNull();
  });

  it.each([
    ['an encrypted message', { isEncrypted: true }, 'agent.linkChip.encrypted'],
    ['an attachment with no text', {}, 'agent.linkChip.attachment'],
  ])('names the author of %s', async (_, message, words) => {
    answerWith({ ...ana, ...message });
    render({ link: nextLink() });

    expect(await screen.findByText(words)).toBeInTheDocument();
    expect(screen.getByText('Ana Souza:')).toBeInTheDocument();
  });

  it.each([
    ['cannot be read', () => Promise.resolve(null)],
    ['fails to load', () => Promise.reject(new Error('offline'))],
    ['does not answer', () => new Promise(() => undefined)],
  ])('names the room of a message that %s', async (_, answer) => {
    const link = nextLink();
    jest.mocked(invoke).mockImplementation(answer as never);
    render({ link });

    await waitFor(() => expect(reads()).toHaveLength(1));
    await act(async () => undefined);
    expect(screen.getByText(FALLBACK)).toBeInTheDocument();
    expect(screen.getByRole('button')).toHaveAttribute(
      'title',
      `${FALLBACK}\n${link}`
    );
  });

  it('reads nothing while the agent has no login in the workspace', async () => {
    render({ link: nextLink() }, null);

    // Two frames, in which an element on screen reports itself.
    await act(
      () =>
        new Promise<void>((resolve) => {
          setTimeout(resolve, 100);
        })
    );
    expect(screen.getByText(FALLBACK)).toBeInTheDocument();
    expect(reads()).toEqual([]);
  });

  it.each([
    ['a room', `${WORKSPACE}channel/general`],
    ['a thread', `${WORKSPACE}channel/general/thread/T1`],
    ['another workspace', 'https://other.example.com/channel/general?msg=M1'],
  ])('shows the link of %s as it is', (_, link) => {
    render({ link });

    expect(screen.getByRole('button')).toHaveTextContent(link);
    expect(screen.getByRole('button')).toHaveAttribute('title', link);
    expect(invoke).not.toHaveBeenCalled();
  });

  it('reads a message once for the composer and the sent messages, and again for another user', async () => {
    const link = nextLink();
    answerWith({ ...ana, text: 'Hi' });
    const entry: AgentEntry = {
      kind: 'user',
      ref: 'u1',
      text: 'Reply to this',
      data: { links: [link] },
      createdAt: 1,
    };
    renderWithStore(
      <ConversationWorkspaceContext.Provider value={WORKSPACE}>
        <LinkChip link={link} workspaceUrl={WORKSPACE} />
        <UserRow entry={entry} />
        <UserRow entry={entry} />
      </ConversationWorkspaceContext.Provider>,
      { preloadedState: state() }
    );
    expect(await screen.findAllByText('Ana Souza:')).toHaveLength(3);
    expect(reads()).toHaveLength(1);

    cleanup();
    render({ link }, 'V');
    await screen.findByText('Ana Souza:');
    expect(reads()).toHaveLength(2);
  });

  it('reads a message far down a long conversation only when it comes into sight', async () => {
    answerWith({ ...ana, text: 'Hi' });
    renderWithStore(
      <div data-testid='log' style={{ height: 100, overflowY: 'auto' }}>
        <div style={{ height: 5000 }} />
        <LinkChip link={nextLink()} workspaceUrl={WORKSPACE} />
      </div>,
      { preloadedState: state() }
    );
    await act(
      () =>
        new Promise<void>((resolve) => {
          setTimeout(resolve, 100);
        })
    );
    expect(reads()).toEqual([]);

    screen.getByTestId('log').scrollTop = 5000;
    expect(await screen.findByText('Ana Souza:')).toBeInTheDocument();
    expect(reads()).toHaveLength(1);
  });
});
