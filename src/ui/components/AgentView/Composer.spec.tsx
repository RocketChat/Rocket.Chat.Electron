import { createRef } from 'react';

import type { AgentProvider } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  renderWithStore,
  screen,
  waitFor,
  within,
} from '../../test-utils';
import { Composer } from './Composer';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { position?: number; count?: number }) =>
      options?.position ? `${key} ${options.position}/${options.count}` : key,
    i18n: { language: 'en', changeLanguage: jest.fn() },
  }),
  Trans: ({ children }: { children: React.ReactNode }) => children,
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

// Fuselage hides a dropdown until it measures its anchor, which jsdom cannot.
jest.mock('@rocket.chat/fuselage', () => ({
  __esModule: true,
  ...jest.requireActual('@rocket.chat/fuselage'),
  Dropdown: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

jest.mock('../../../ipc/renderer', () => ({
  invoke: jest.fn(() => Promise.resolve([])),
}));

jest.mock('./attachments', () => ({
  ...jest.requireActual('./attachments'),
  readAttachment: async () => 'data:image/png;base64,BBBB',
}));

// The gallery needs a real layout; the spec checks only when it opens.
jest.mock('./ImageViewer', () => ({
  ImageViewer: () => <div data-testid='image-viewer' />,
}));

const renderComposer = (
  text: string,
  onTextChange = jest.fn(),
  provider: AgentProvider = 'claude',
  overrides: Record<string, unknown> = {}
) => {
  const props = {
    text,
    onTextChange,
    suggestion: null,
    lastPrompt: 'Summarize the room',
    links: [],
    onRemoveLink: jest.fn(),
    view: undefined,
    onRemoveView: jest.fn(),
    removedView: undefined,
    onRestoreView: jest.fn(),
    quote: null,
    onRemoveQuote: jest.fn(),
    images: [],
    onImagesChange: jest.fn(),
    provider,
    providerStatuses: [],
    isProviderLocked: false,
    conversationId: null,
    onProviderChange: jest.fn(),
    runtimeMode: 'approval-required' as const,
    onRuntimeModeChange: jest.fn(),
    messageTools: { draft: false, send: false, actions: [] },
    onMessageToolsChange: jest.fn(),
    configs: { claude: [], codex: [], grok: [], opencode: [] },
    onConfigChange: jest.fn(),
    onError: jest.fn(),
    onMention: jest.fn(),
    workspaceUrl: 'https://open.example.com',
    isWorking: false,
    canQueue: false,
    queued: [],
    onEditQueued: jest.fn(),
    onRemoveQueued: jest.fn(),
    disabled: false,
    onSend: jest.fn(),
    onStop: jest.fn(),
    inputRef: createRef<HTMLTextAreaElement>(),
    modelButtonRef: createRef<HTMLButtonElement>(),
    ...overrides,
  };
  const view = renderWithStore(<Composer {...props} />);
  return {
    input: screen.getByRole('combobox'),
    onTextChange,
    props,
    setText: (next: string) =>
      view.rerender(<Composer {...props} text={next} />),
    rerender: (next: Record<string, unknown>) =>
      view.rerender(<Composer {...props} {...next} />),
  };
};

describe('Composer prompt recall', () => {
  it('puts the last prompt back on ArrowUp in an empty composer', () => {
    const { input, onTextChange } = renderComposer('');
    expect(fireEvent.keyDown(input, { key: 'ArrowUp' })).toBe(false);
    expect(onTextChange).toHaveBeenCalledWith('Summarize the room');
  });

  it('empties the composer on ArrowDown right after a recall', () => {
    const { input, onTextChange, setText } = renderComposer('');
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    setText('Summarize the room');
    expect(fireEvent.keyDown(input, { key: 'ArrowDown' })).toBe(false);
    expect(onTextChange).toHaveBeenLastCalledWith('');
  });

  it('keeps the default caret keys in typed text', () => {
    const { input, onTextChange } = renderComposer('Summarize the room');
    expect(fireEvent.keyDown(input, { key: 'ArrowUp' })).toBe(true);
    expect(fireEvent.keyDown(input, { key: 'ArrowDown' })).toBe(true);
    expect(onTextChange).not.toHaveBeenCalled();
  });
});

describe('Composer sending', () => {
  it('sends once on Enter', () => {
    const { input, props } = renderComposer('Hello');
    expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(false);
    expect(props.onSend).toHaveBeenCalledTimes(1);
  });

  it('keeps Shift+Enter for a new line', () => {
    const { input, props } = renderComposer('Hello');
    expect(fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })).toBe(
      true
    );
    expect(props.onSend).not.toHaveBeenCalled();
  });

  it('shows the stop button while a turn runs', () => {
    const { props } = renderComposer('Hello', jest.fn(), 'claude', {
      isWorking: true,
    });
    expect(screen.queryByRole('button', { name: 'agent.send' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'agent.stop' }));
    expect(props.onStop).toHaveBeenCalledTimes(1);
  });

  it('does not send on Enter during a turn when the queue is off', () => {
    const { input, props } = renderComposer('Hello', jest.fn(), 'claude', {
      isWorking: true,
    });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(props.onSend).not.toHaveBeenCalled();
  });

  it('queues on Enter or the button during a turn when the queue is on', () => {
    const { input, props } = renderComposer('Hello', jest.fn(), 'claude', {
      isWorking: true,
      canQueue: true,
    });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'agent.queue.add' }));
    expect(props.onSend).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'agent.stop' })).toBeTruthy();
  });

  it('stops the answer on Escape only when the queue is on', () => {
    const off = renderComposer('', jest.fn(), 'claude', { isWorking: true });
    fireEvent.keyDown(off.input, { key: 'Escape' });
    expect(off.props.onStop).not.toHaveBeenCalled();
    off.rerender({ canQueue: true });
    fireEvent.keyDown(off.input, { key: 'Escape' });
    expect(off.props.onStop).toHaveBeenCalledTimes(1);
  });

  it('keeps the answer when Escape only cancels an IME candidate', () => {
    const { input, props } = renderComposer('', jest.fn(), 'claude', {
      isWorking: true,
      canQueue: true,
    });
    fireEvent.keyDown(input, { key: 'Escape', isComposing: true });
    expect(props.onStop).not.toHaveBeenCalled();
  });

  const queuedPrompt = (id: string, text: string) => ({
    id,
    input: { text, links: [], images: [], mentions: [] },
  });

  it('lists the queued prompts in order, each with edit and remove', () => {
    const { props } = renderComposer('', jest.fn(), 'claude', {
      isWorking: true,
      canQueue: true,
      queued: [
        queuedPrompt('q1', 'Next question'),
        queuedPrompt('q2', 'Then this'),
      ],
    });
    const list = screen.getByRole('list', { name: 'agent.queue.title' });
    const [first, second] = screen.getAllByRole('listitem');
    expect(first.textContent).toContain('agent.queue.position 1/2');
    expect(second.textContent).toContain('agent.queue.position 2/2');
    expect(list.textContent).toContain('Next question');
    expect(screen.getByText(/agent.queue.startsAfter/)).toBeTruthy();
    fireEvent.click(
      screen.getAllByRole('button', { name: 'agent.queue.edit' })[1]
    );
    expect(props.onEditQueued).toHaveBeenCalledWith('q2');
    fireEvent.click(
      screen.getAllByRole('button', { name: 'agent.queue.remove' })[0]
    );
    expect(props.onRemoveQueued).toHaveBeenCalledWith('q1');
  });

  it('expands a queued prompt to its full text on click', () => {
    renderComposer('', jest.fn(), 'claude', {
      isWorking: true,
      canQueue: true,
      queued: [queuedPrompt('q1', 'Line one\nLine two')],
    });
    const text = screen.getByRole('button', { name: /Line one/ });
    expect(text.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(text);
    expect(text.getAttribute('aria-expanded')).toBe('true');
    expect(text.style.whiteSpace).toBe('pre-wrap');
    fireEvent.keyDown(text, { key: 'Enter' });
    expect(text.getAttribute('aria-expanded')).toBe('false');
  });

  it('shows an expand control only on a queued prompt cut at its end', () => {
    // jsdom lays out nothing: the row text that holds 'Line one' reads wider than its box.
    const widths = jest
      .spyOn(HTMLElement.prototype, 'scrollWidth', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.textContent?.startsWith('Line one') ? 200 : 50;
      });
    const boxes = jest
      .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
      .mockReturnValue(100);
    renderComposer('', jest.fn(), 'claude', {
      isWorking: true,
      canQueue: true,
      queued: [
        queuedPrompt('q1', 'Short'),
        queuedPrompt('q2', 'Line one and more words'),
        queuedPrompt('q3', 'Fits\nbut has two lines'),
      ],
    });
    const [short, long, lines] = screen.getAllByRole('listitem');
    expect(within(lines).getByLabelText('agent.queue.expand')).toBeTruthy();
    expect(within(short).queryByLabelText('agent.queue.expand')).toBeNull();
    fireEvent.click(within(long).getByLabelText('agent.queue.expand'));
    expect(within(long).getByLabelText('agent.queue.collapse')).toBeTruthy();
    expect(
      within(long)
        .getByRole('button', { name: /Line one/ })
        .getAttribute('aria-expanded')
    ).toBe('true');
    widths.mockRestore();
    boxes.mockRestore();
  });

  it('moves a queued prompt up or down, with no move past either end', () => {
    const onMoveQueued = jest.fn();
    renderComposer('', jest.fn(), 'claude', {
      isWorking: true,
      canQueue: true,
      onMoveQueued,
      queued: [
        queuedPrompt('q1', 'A'),
        queuedPrompt('q2', 'B'),
        queuedPrompt('q3', 'C'),
      ],
    });
    const [first, , last] = screen.getAllByRole('listitem');
    expect(within(first).queryByLabelText('agent.queue.moveUp')).toBeNull();
    expect(within(last).queryByLabelText('agent.queue.moveDown')).toBeNull();
    fireEvent.click(within(last).getByLabelText('agent.queue.moveUp'));
    expect(onMoveQueued).toHaveBeenCalledWith('q3', -1);
    fireEvent.click(within(first).getByLabelText('agent.queue.moveDown'));
    expect(onMoveQueued).toHaveBeenCalledWith('q1', 1);
  });

  it('shows the edited queued prompt as editing in the composer, with Cancel', () => {
    const onCancelEditQueued = jest.fn();
    renderComposer('', jest.fn(), 'claude', {
      isWorking: true,
      canQueue: true,
      editingQueued: 'q2',
      onCancelEditQueued,
      onMoveQueued: jest.fn(),
      queued: [queuedPrompt('q1', 'A'), queuedPrompt('q2', 'B')],
    });
    const [first, second] = screen.getAllByRole('listitem');
    expect(first.textContent).not.toContain('agent.queue.editing');
    expect(second.textContent).toContain('agent.queue.position 2/2');
    expect(second.textContent).toContain('agent.queue.editing');
    expect(within(second).queryByLabelText('agent.queue.edit')).toBeNull();
    expect(within(second).queryByLabelText('agent.queue.moveUp')).toBeNull();
    expect(within(first).getByLabelText('agent.queue.moveDown')).toBeTruthy();
    fireEvent.click(
      within(second).getByRole('button', { name: 'agent.queue.cancelEdit' })
    );
    expect(onCancelEditQueued).toHaveBeenCalled();
  });

  it('shows the Esc hint during an answer only when the queue is on', () => {
    const view = renderComposer('', jest.fn(), 'claude', { isWorking: true });
    expect(screen.queryByText(/agent.queue.escHint/)).toBeNull();
    view.rerender({ canQueue: true });
    expect(screen.getByText(/agent.queue.escHint/)).toBeTruthy();
    view.rerender({ canQueue: true, isWorking: false });
    expect(screen.queryByText(/agent.queue.escHint/)).toBeNull();
  });

  it('shows no queue controls when nothing is queued', () => {
    renderComposer('', jest.fn(), 'claude', { isWorking: true });
    expect(
      screen.queryByRole('list', { name: 'agent.queue.title' })
    ).toBeNull();
    expect(screen.queryByText(/agent.queue.startsAfter/)).toBeNull();
  });
});

describe('Composer message tools', () => {
  it('names the highest message tool on the access button', () => {
    const { rerender } = renderComposer('', jest.fn(), 'claude', {
      messageTools: { draft: true, send: true, actions: [] },
    });
    expect(
      screen.getByRole('button', {
        name: 'agent.runtimeMode.approval-required.label, agent.runtimeMode.messages.send.label',
      })
    ).toHaveAttribute('aria-haspopup', 'listbox');

    rerender({ messageTools: { draft: true, send: false, actions: [] } });
    expect(
      screen.getByRole('button', {
        name: 'agent.runtimeMode.approval-required.label, agent.runtimeMode.messages.draft.label',
      })
    ).toBeInTheDocument();
  });

  it('names no send tool for an agent that never asks first', () => {
    renderComposer('', jest.fn(), 'grok', {
      messageTools: { draft: false, send: true, actions: [] },
    });
    expect(
      screen.getByRole('button', {
        name: 'agent.runtimeMode.approval-required.label',
      })
    ).toBeInTheDocument();
  });
});

// jsdom's DragEvent takes no plain dataTransfer object.
const drop = (types: string[], files: File[]) => {
  const input = screen.getByRole('combobox');
  const event = createEvent.drop(input);
  Object.defineProperty(event, 'dataTransfer', { value: { types, files } });
  return fireEvent(input, event);
};

describe('Composer attached images', () => {
  it('lets dropped text go into the input', () => {
    renderComposer('');
    expect(drop(['text/plain'], [])).toBe(true);
  });

  it('keeps the image limit when another attach finished first', async () => {
    const onImagesChange = jest.fn();
    const onError = jest.fn();
    const { rerender } = renderComposer('', jest.fn(), 'claude', {
      images: Array(8).fill('data:image/png;base64,AAAA'),
      onImagesChange,
      onError,
    });
    const files = [1, 2].map(
      (n) => new File(['x'], `${n}.png`, { type: 'image/png' })
    );
    drop(['Files'], files);
    // A paste added one image while these two were read.
    rerender({ images: Array(9).fill('data:image/png;base64,AAAA') });
    await waitFor(() => expect(onImagesChange).toHaveBeenCalled());
    expect(onError).toHaveBeenCalledWith('agent.attachment.tooMany');
    const update = onImagesChange.mock.calls[0][0] as (
      images: string[]
    ) => string[];
    expect(update(Array(9).fill('data:image/png;base64,AAAA'))).toHaveLength(
      10
    );
  });

  it('removes an image without opening it', () => {
    const onImagesChange = jest.fn();
    renderComposer('', jest.fn(), 'claude', {
      images: ['data:image/png;base64,AAAA'],
      onImagesChange,
    });
    expect(screen.getByText('png')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'agent.attachment.remove' })
    );
    const update = onImagesChange.mock.calls[0][0] as (
      images: string[]
    ) => string[];
    expect(update(['data:image/png;base64,AAAA'])).toEqual([]);
    expect(screen.queryByTestId('image-viewer')).toBeNull();
  });

  it('opens the save and copy menu of an image', () => {
    renderComposer('', jest.fn(), 'claude', {
      images: ['data:image/png;base64,AAAA'],
    });
    fireEvent.contextMenu(screen.getByText('agent.attachment.caption'), {
      clientX: 10,
      clientY: 20,
    });
    expect(invoke).toHaveBeenCalledWith(
      'agent/image-context-menu',
      'data:image/png;base64,AAAA',
      'agent.attachment.caption',
      10,
      20,
      null
    );
  });

  it('opens an image in the viewer', () => {
    renderComposer('', jest.fn(), 'claude', {
      images: ['data:image/png;base64,AAAA'],
    });
    fireEvent.click(screen.getByText('agent.attachment.caption'));
    expect(screen.getByTestId('image-viewer')).toBeInTheDocument();
  });

  it('closes the viewer when the image it shows is removed', () => {
    const images = ['data:image/png;base64,AAAA', 'data:image/png;base64,BBBB'];
    const { rerender } = renderComposer('', jest.fn(), 'claude', { images });
    fireEvent.click(screen.getAllByText('agent.attachment.caption')[1]);
    expect(screen.getByTestId('image-viewer')).toBeInTheDocument();

    rerender({ images: images.slice(0, 1) });

    expect(screen.queryByTestId('image-viewer')).toBeNull();

    // A new image later does not reopen the closed viewer.
    rerender({ images });
    expect(screen.queryByTestId('image-viewer')).toBeNull();
  });
});

describe('Composer suggestion', () => {
  const suggestion = 'Who has the next step?';
  const chip = () => screen.queryByRole('button', { name: 'agent.suggestion' });

  it('goes in the composer on Tab or a click, and is not sent', () => {
    const { input, onTextChange, props } = renderComposer(
      '',
      jest.fn(),
      'claude',
      { suggestion }
    );
    fireEvent.keyDown(input, { key: 'Tab' });
    fireEvent.click(chip() as HTMLElement);
    expect(onTextChange.mock.calls).toEqual([[suggestion], [suggestion]]);
    expect(props.onSend).not.toHaveBeenCalled();
  });

  it('leaves Tab alone with Shift, with a text, and while the agent works', () => {
    const { input, setText, onTextChange } = renderComposer(
      '',
      jest.fn(),
      'claude',
      { suggestion }
    );
    expect(fireEvent.keyDown(input, { key: 'Tab', shiftKey: true })).toBe(true);
    setText('A text');
    expect(chip()).toBeNull();
    expect(fireEvent.keyDown(input, { key: 'Tab' })).toBe(true);
    cleanup();

    renderComposer('', jest.fn(), 'claude', { suggestion, isWorking: true });
    expect(chip()).toBeNull();
    expect(onTextChange).not.toHaveBeenCalled();
  });
});

describe('Composer skills', () => {
  const skills = [
    { name: 'daily-priorities', description: 'What waits' },
    { name: 'my-weekly', description: '' },
    { name: 'weekly-update', description: 'The last seven days' },
  ];

  beforeEach(() => {
    jest
      .mocked(invoke)
      .mockImplementation(((channel: string) =>
        Promise.resolve(
          channel === 'agent/list-skills' ? skills : []
        )) as typeof invoke);
  });

  const typed = async (text: string) => {
    const composer = renderComposer('');
    // The change gives the caret, and the new prop gives the text.
    fireEvent.change(composer.input, { target: { value: text } });
    composer.setText(text);
    // The list of skills arrives in a later task.
    await act(async () => undefined);
    return composer;
  };
  const options = () =>
    screen.queryAllByRole('option').map((option) => option.textContent);

  it('offers the skills on a / at the start, those that start with the name first', async () => {
    await typed('/we');
    expect(options()).toEqual([
      '/weekly-updateThe last seven days',
      '/my-weekly',
    ]);
  });

  it('puts the skills that the user ran last first', async () => {
    jest
      .mocked(invoke)
      .mockImplementation(((channel: string) =>
        Promise.resolve(
          channel === 'agent/list-skills'
            ? [{ ...skills[1], recent: true }, skills[0], skills[2]]
            : []
        )) as typeof invoke);

    await typed('/we');

    expect(options()).toEqual([
      '/my-weeklyagent.skills.recent',
      '/weekly-updateThe last seven days',
    ]);
  });

  it('stays closed for a / later in the text, after the name, and for an unknown name', async () => {
    for (const text of ['see /we', '/weekly-update for me', '/tmp/x', '/zzz']) {
      // eslint-disable-next-line no-await-in-loop -- one composer at a time
      const { input } = await typed(text);
      expect(options()).toEqual([]);
      expect(input).toHaveAttribute('aria-expanded', 'false');
      cleanup();
    }
  });

  it('offers the commands of the conversation, with the name of their agent', async () => {
    jest.mocked(invoke).mockImplementation(((
      channel: string,
      conversationId: unknown
    ) =>
      Promise.resolve(
        channel === 'agent/list-skills' && conversationId === 'c1'
          ? [
              ...skills,
              {
                name: 'plugin:weigh',
                description: 'Weighs',
                agent: 'claude',
              },
            ]
          : []
      )) as typeof invoke);
    const { input, setText, onTextChange } = renderComposer(
      '',
      jest.fn(),
      'claude',
      { conversationId: 'c1' }
    );
    fireEvent.change(input, { target: { value: '/plugin:we' } });
    setText('/plugin:we');
    await act(async () => undefined);
    expect(options()).toEqual(['/plugin:weighClaude AgentWeighs']);
    fireEvent.keyDown(input, { key: 'Tab' });
    expect(onTextChange).toHaveBeenLastCalledWith('/plugin:weigh ');
  });

  it('puts the picked skill in the text, and does not send it', async () => {
    const { input, onTextChange, props } = await typed('/we');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onTextChange).toHaveBeenLastCalledWith('/my-weekly ');
    expect(props.onSend).not.toHaveBeenCalled();
  });

  it('sends a complete name on Enter', async () => {
    const { input, props } = await typed('/weekly-update');
    expect(options()).toHaveLength(1);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(props.onSend).toHaveBeenCalledTimes(1);
  });

  it('closes on Escape until the next name', async () => {
    const { input, setText } = await typed('/we');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(options()).toEqual([]);
    setText('');
    fireEvent.change(input, { target: { value: '/' } });
    setText('/');
    expect(options()).toHaveLength(3);
  });
});

describe('Composer message link', () => {
  it('names the message of a hand-off and can send it before its text loads', () => {
    const link = 'https://open.example.com/channel/general?msg=M1';
    const { props } = renderComposer('', jest.fn(), 'claude', {
      links: [link],
    });

    expect(screen.queryByText(link)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'agent.send' }));
    expect(props.onSend).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('agent.linkChip.message'));
    expect(props.onRemoveLink).toHaveBeenCalledWith(link);
  });
});
