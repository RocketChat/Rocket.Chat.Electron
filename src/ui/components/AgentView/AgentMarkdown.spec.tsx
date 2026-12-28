import { act, createEvent, fireEvent, waitFor } from '@testing-library/react';

import { invoke } from '../../../ipc/renderer';
import { renderWithStore } from '../../test-utils';
import { AgentMarkdown } from './AgentMarkdown';
import { RealNamesContext, USER_MENTION } from './userMentions';
import { ConversationWorkspaceContext } from './workspaceLinks';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock('../../../ipc/renderer', () => ({ invoke: jest.fn() }));

jest.mock('electron', () => ({ clipboard: { writeText: jest.fn() } }));

const WORKSPACE = 'https://chat.example.com/';

const renderAnswer = (text: string, conversationId: string | null = null) =>
  renderWithStore(
    <AgentMarkdown text={text} conversationId={conversationId} />,
    { preloadedState: { servers: [{ url: WORKSPACE }] } as never }
  );

const answerWith = (replies: Record<string, unknown>): typeof invoke =>
  (async (channel: string) => replies[channel] ?? []) as never;

beforeEach(() => jest.mocked(invoke).mockReset());

describe('AgentMarkdown links', () => {
  it('shows a workspace link as a chip that the main process opens', () => {
    const view = renderAnswer(`See [general](${WORKSPACE}channel/general).`);
    const chip = view.getByRole('link', { name: 'general' });
    expect(chip.getAttribute('data-agent-chip-kind')).toBe('room');
    expect(chip.title).toBe(`${WORKSPACE}channel/general`);
    expect(chip.querySelector('.rcx-icon')).not.toBeNull();
    fireEvent.click(chip);
    expect(invoke).toHaveBeenCalledWith(
      'agent/open-link',
      `${WORKSPACE}channel/general`
    );
  });

  it('names an omnichannel room link as omnichannel, not as a direct message', () => {
    const href = `${WORKSPACE}live/abc123`;
    const view = renderAnswer(href);
    const chip = view.container.querySelector('a[data-agent-chip]');
    expect(chip?.textContent).toContain('agent.view.live');
    expect(chip?.textContent).not.toContain('agent.linkChip.direct');
  });

  it('opens any other link through the main process, never in the window', () => {
    const view = renderAnswer('Read [the docs](https://docs.example.com/x).');
    const link = view.getByRole('link', { name: 'the docs' });
    const click = createEvent.click(link);
    fireEvent(link, click);
    expect(click.defaultPrevented).toBe(true);
    expect(invoke).toHaveBeenCalledWith(
      'agent/open-link',
      'https://docs.example.com/x'
    );
  });

  it('opens a middle-clicked link through the main process, not in a new window', () => {
    const view = renderAnswer('Read [the docs](https://docs.example.com/x).');
    const link = view.getByRole('link', { name: 'the docs' });
    const auxClick = createEvent(
      'auxclick',
      link,
      { button: 1, bubbles: true, cancelable: true },
      { EventType: 'MouseEvent' }
    );
    fireEvent(link, auxClick);
    expect(auxClick.defaultPrevented).toBe(true);
    expect(invoke).toHaveBeenCalledWith(
      'agent/open-link',
      'https://docs.example.com/x'
    );
  });
});

describe('AgentMarkdown relative room links', () => {
  const renderInWorkspace = (
    text: string,
    workspace: string | null = WORKSPACE
  ) =>
    renderWithStore(
      <ConversationWorkspaceContext.Provider value={workspace}>
        <AgentMarkdown text={text} conversationId={null} />
      </ConversationWorkspaceContext.Provider>,
      {
        preloadedState: { servers: [{ url: workspace ?? WORKSPACE }] } as never,
      }
    );
  const chipOf = (container: HTMLElement) =>
    container.querySelector('a[data-agent-chip]');

  it.each([
    '/group/release-room',
    '/channel/general',
    '/direct/bob',
    '/channel/general?msg=abc123',
    '/channel/general/thread/abc123',
    '/live/abc123',
  ])('shows [label](%s) as the chip of its full link', (path) => {
    const relative = renderInWorkspace(`See [Release room](${path}).`);
    const full = renderInWorkspace(
      `See [Release room](${WORKSPACE}${path.slice(1)}).`
    );
    expect(chipOf(relative.container)).not.toBeNull();
    expect(chipOf(relative.container)?.outerHTML).toBe(
      chipOf(full.container)?.outerHTML
    );
  });

  it('opens a relative room link in the conversation workspace', () => {
    const view = renderInWorkspace('See [Release room](/group/release-room).');
    fireEvent.click(view.getByRole('link', { name: 'Release room' }));
    expect(invoke).toHaveBeenCalledWith(
      'agent/open-link',
      `${WORKSPACE}group/release-room`
    );
  });

  it('resolves a relative link under the path of a workspace served under a subpath', () => {
    const sub = 'https://example.org/chat/';
    const view = renderInWorkspace('[Release room](/group/release-room)', sub);
    fireEvent.click(view.getByRole('link', { name: 'Release room' }));
    expect(invoke).toHaveBeenCalledWith(
      'agent/open-link',
      'https://example.org/chat/group/release-room'
    );
  });

  it('shows no chip for a relative link without a conversation workspace', () => {
    const view = renderInWorkspace(
      'See [Release room](/group/release-room).',
      null
    );
    expect(chipOf(view.container)).toBeNull();
    expect(view.container.textContent).toContain(
      'See [Release room](/group/release-room).'
    );
  });

  it('keeps a relative link in inline code as written', () => {
    const view = renderInWorkspace(
      'Use `[Release room](/group/release-room)`.'
    );
    expect(chipOf(view.container)).toBeNull();
    expect(view.container.textContent).toContain(
      '[Release room](/group/release-room)'
    );
  });

  it('keeps a relative link in a code block as written', async () => {
    const view = renderInWorkspace(
      '```\n[Release room](/group/release-room)\n```'
    );
    expect((await view.findByRole('region')).textContent).toContain(
      '[Release room](/group/release-room)'
    );
    expect(chipOf(view.container)).toBeNull();
  });

  it('keeps a bare path with no link syntax as text', () => {
    const view = renderInWorkspace('Open /group/release-room later.');
    expect(chipOf(view.container)).toBeNull();
    expect(view.container.textContent).toContain(
      'Open /group/release-room later.'
    );
  });

  it.each([
    '/admin',
    '/api/v1/users.info',
    '//evil.example.com/group/x',
    '/%5Cevil.example.com/group/x',
    '/%2F%2Fevil.example.com/group/x',
    '/group/x/../../admin',
    '/group/x%2F..%2F..%2Fadmin',
  ])('keeps [label](%s) as text, with no chip and no anchor', (target) => {
    const view = renderInWorkspace(`Read [Release room](${target}).`);
    expect(chipOf(view.container)).toBeNull();
    expect(view.container.querySelector('a')).toBeNull();
    expect(view.container.textContent).toContain(
      `Read [Release room](${target}).`
    );
  });

  it.each([
    'javascript:alert(1)',
    'data:text/html,x',
    'file:///etc/passwd',
    // The parser reads a backslash target as a file: link.
    '/\\evil.example.com/group/x',
  ])('shows no chip for [label](%s)', (target) => {
    const view = renderInWorkspace(`Read [Release room](${target}).`);
    expect(chipOf(view.container)).toBeNull();
  });
});

describe('AgentMarkdown untrusted text', () => {
  it('shows HTML in the answer as text', () => {
    const html =
      '<style>button{order:-1}</style><div style="position:fixed;inset:0">fake</div><img src="https://evil.example.com/x.png">';
    const { container } = renderAnswer(`Hi ${html}`);
    expect(container.querySelector('style, img, [style]')).toBeNull();
    expect(container.textContent).toContain(html);
  });

  it('renders each streamed chunk of partial Markdown', async () => {
    const answer =
      '# Plan\n\n**Bold *and* `code` with [a link](https://x.example.com/a) and @ana.b2\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```ts\nconst a = 1;\n```\n\n1. one\n2. ![img](https://x.example.com/i.png)';
    const view = renderAnswer('');
    for (let end = 1; end <= answer.length; end += 3)
      view.rerender(
        <AgentMarkdown text={answer.slice(0, end)} conversationId={null} />
      );
    view.rerender(<AgentMarkdown text={answer} conversationId={null} />);
    expect(await view.findByText('one')).not.toBeNull();
  });
});

describe('AgentMarkdown blocks', () => {
  it('gives a code block a bar with its language and a Copy button', async () => {
    const view = renderAnswer('```js\nconst a = 1;\n```');
    expect((await view.findByRole('region')).textContent).toContain(
      'const a = 1;'
    );
    const bar = view.container.querySelector('[data-agent-block-bar]');
    expect(bar?.querySelector('span')?.textContent).toBe('js');
    expect(view.getByRole('button', { name: 'agent.copy' })).not.toBeNull();
  });

  it('keeps blank lines between paragraphs but not around a code block or a table', () => {
    const view = renderAnswer(
      'One.\n\nTwo.\n\n```\nx\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nThree.'
    );
    const blocks = [
      ...view.container.querySelector('[data-agent-block]')!.parentElement!
        .children,
    ].map((child) => {
      if (child.tagName === 'BR') return 'br';
      return child.hasAttribute('data-agent-block') ? 'block' : 'text';
    });
    expect(blocks).toEqual(['text', 'br', 'text', 'block', 'block', 'text']);
  });

  it('gives a table a Copy button and a box that scrolls with an edge fade', () => {
    const observed: Element[] = [];
    window.ResizeObserver = class {
      observe(target: Element) {
        observed.push(target);
      }

      disconnect() {}
    } as never;
    const view = renderAnswer('| a | b |\n|---|---|\n| 1 | 2 |');
    const scroll = view.container.querySelector('[data-agent-table-scroll]');
    expect(scroll?.querySelector('table')).not.toBeNull();
    expect(observed).toEqual([scroll]);
    expect(view.getByRole('button', { name: 'agent.copy' })).not.toBeNull();
  });
});

describe('AgentMarkdown people', () => {
  it('makes each @username and each name the agent read open the card', async () => {
    jest.mocked(invoke).mockImplementation(
      answerWith({
        'agent/seen-people': [{ username: 'rohit.b', name: 'Rohit Bansal' }],
      })
    );
    const view = renderAnswer(
      'Ask @diego.mello. Rohit Bansal answered, not x@josé.com, @all or `@code`.',
      'c1'
    );
    await waitFor(() =>
      expect(view.container.querySelectorAll(USER_MENTION)).toHaveLength(2)
    );
    const mentions = [
      ...view.container.querySelectorAll<HTMLElement>(USER_MENTION),
    ];
    expect(
      mentions.map((mention) => [mention.textContent, mention.dataset.uid])
    ).toEqual([
      ['diego.mello', '@diego.mello'],
      ['Rohit Bansal', '~rohit.b'],
    ]);
    expect(view.container.textContent).toContain('diego.mello. Rohit');
    expect(mentions.every((mention) => mention.tabIndex === 0)).toBe(true);
    expect(
      mentions.every(
        (mention) => mention.getAttribute('aria-haspopup') === 'dialog'
      )
    ).toBe(true);
  });
});

describe('AgentMarkdown full names', () => {
  it('shows the full name of each person the agent read, when the workspace does', async () => {
    jest.mocked(invoke).mockImplementation(
      answerWith({
        'agent/seen-people': [{ username: 'rohit.b', name: 'Rohit Bansal' }],
      })
    );
    const { container } = renderWithStore(
      <RealNamesContext.Provider value>
        <AgentMarkdown
          text='Ask @rohit.b, rohit.b or @diego.mello.'
          conversationId='c-names'
        />
      </RealNamesContext.Provider>,
      { preloadedState: { servers: [{ url: WORKSPACE }] } as never }
    );
    await waitFor(() =>
      expect(
        [...container.querySelectorAll<HTMLElement>(USER_MENTION)].map(
          ({ textContent, dataset }) => [textContent, dataset.uid]
        )
      ).toEqual([
        ['Rohit Bansal', '@rohit.b'],
        ['Rohit Bansal', '~rohit.b'],
        ['diego.mello', '@diego.mello'],
      ])
    );
  });
});

describe('AgentMarkdown user card', () => {
  it('gives a person with no picture a blank avatar, not one that loads forever', async () => {
    jest.mocked(invoke).mockImplementation(
      answerWith({
        'agent/user-card': { username: 'nopic', name: 'No Pic', avatar: null },
        'agent/stored-user-card': null,
      })
    );
    const view = renderAnswer('Ask @nopic', 'c1');
    const mention = await view.findByText('nopic');
    fireEvent.click(mention);
    const avatar = await waitFor(() => {
      const image = document.querySelector<HTMLImageElement>(
        '[role="dialog"] img'
      );
      expect(image).not.toBeNull();
      return image!;
    });
    expect(avatar.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
  });
});

describe('AgentMarkdown images', () => {
  const IMAGE = 'https://chat.example.com/a.png';

  it('loads no image itself, wherever the answer puts it', async () => {
    jest
      .mocked(invoke)
      .mockImplementation((async (channel: string, _id: string, src: string) =>
        channel === 'agent/resolve-image'
          ? { kind: 'ask', url: src, seen: false }
          : []) as never);
    const sources = [1, 2, 3, 4].map(
      (index) => `https://evil.example.com/${index}.png`
    );
    const view = renderAnswer(
      [
        `![a](${sources[0]})`,
        `- item ![b](${sources[1]})`,
        `| x | ![c](${sources[2]}) |\n|---|---|\n| 1 | 2 |`,
        `||![d](${sources[3]})||`,
      ].join('\n\n'),
      'c1'
    );
    const loadButtons = () =>
      view.queryAllByRole('button', { name: 'agent.image.load' });
    // The image in the spoiler shows once the user reveals it.
    await waitFor(() => expect(loadButtons()).toHaveLength(3));
    fireEvent.click(
      view.getByRole('button', { name: 'Spoiler_hidden_activate_to_reveal' })
    );
    await waitFor(() => expect(loadButtons()).toHaveLength(4));
    expect(view.container.querySelector('img')).toBeNull();
    expect(
      jest
        .mocked(invoke)
        .mock.calls.filter(([channel]) => channel === 'agent/resolve-image')
        .map(([, , src]) => src)
    ).toEqual(expect.arrayContaining(sources));
  });

  it('shows images that stand alone together side by side', () => {
    jest
      .mocked(invoke)
      .mockImplementation(
        answerWith({ 'agent/resolve-image': { kind: 'failed', url: IMAGE } })
      );
    const view = renderAnswer(`![a](${IMAGE}) ![b](${IMAGE}?b)`, 'c1');
    expect(
      view.container.querySelectorAll('[data-agent-image][data-compact]')
    ).toHaveLength(2);
  });

  it('keeps a loaded image when the next chunk arrives', async () => {
    jest.mocked(invoke).mockImplementation(
      answerWith({
        'agent/resolve-image': {
          kind: 'loaded',
          dataUrl: 'data:image/png;base64,AA==',
          url: IMAGE,
          external: false,
          seen: true,
        },
      })
    );
    const view = renderAnswer(`![a](${IMAGE})`, 'c1');
    const image = await view.findByRole('button', { name: 'a' });
    await act(async () => {
      view.rerender(
        <AgentMarkdown
          text={`![a](${IMAGE})\n\nmore text`}
          conversationId='c1'
        />
      );
    });
    expect(view.container.textContent).toContain('more text');
    expect(view.getByRole('button', { name: 'a' })).toBe(image);
    expect(image.isConnected).toBe(true);
  });
});
