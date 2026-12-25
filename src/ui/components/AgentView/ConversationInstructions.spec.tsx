import { invoke } from '../../../ipc/renderer';
import {
  act,
  fireEvent,
  render,
  screen,
  userEvent,
  waitFor,
} from '../../test-utils';
import { ConversationInstructions } from './ConversationInstructions';
import { ConversationInstructionsChip } from './ConversationInstructionsChip';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

jest.mock('../../../ipc/renderer', () => ({ invoke: jest.fn() }));

describe('ConversationInstructions', () => {
  it('saves the typed text, and offers Remove only for saved instructions', async () => {
    const onSave = jest.fn();
    render(
      <ConversationInstructions
        instructions={null}
        onSave={onSave}
        onCancel={jest.fn()}
      />
    );
    const save = screen.getByRole('button', {
      name: 'agent.instructions.save',
    });
    expect(save).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: 'agent.instructions.remove' })
    ).toBeNull();

    await userEvent.type(
      screen.getByRole('textbox', { name: 'agent.instructions.title' }),
      'Answer in one word.'
    );
    await userEvent.click(save);
    expect(onSave).toHaveBeenCalledWith('Answer in one word.');
  });

  it('removes saved instructions with an empty text', async () => {
    const onSave = jest.fn();
    render(
      <ConversationInstructions
        instructions='Answer in one word.'
        onSave={onSave}
        onCancel={jest.fn()}
      />
    );
    expect(
      screen.getByRole('textbox', { name: 'agent.instructions.title' })
    ).toHaveValue('Answer in one word.');
    await userEvent.click(
      screen.getByRole('button', { name: 'agent.instructions.remove' })
    );
    expect(onSave).toHaveBeenCalledWith('');
  });

  it('floats over the transcript and says that scheduled tasks do not get the instructions', () => {
    render(
      <ConversationInstructions
        instructions={null}
        onSave={jest.fn()}
        onCancel={jest.fn()}
      />
    );
    const dialog = screen.getByRole('dialog', {
      name: 'agent.instructions.title',
    });
    expect(getComputedStyle(dialog).position).toBe('absolute');
    expect(dialog).toHaveTextContent('agent.instructions.scheduled');
  });

  it('keeps words whole in the field, and breaks only a word wider than it', () => {
    render(
      <ConversationInstructions
        instructions={null}
        onSave={jest.fn()}
        onCancel={jest.fn()}
      />
    );
    const field = screen.getByRole('textbox', {
      name: 'agent.instructions.title',
    });
    expect(field.style.wordBreak).toBe('normal');
    expect(field.style.overflowWrap).toBe('anywhere');
  });
});

describe('default instructions of the open room', () => {
  const WORKSPACE = 'https://chat.example.com/';
  // The name turns the text around it, as a hostile room name could.
  const NAME = '\u202egeneral';
  const LINK = `${WORKSPACE}channel/${encodeURIComponent(NAME)}`;
  const onSave = jest.fn();
  const onError = jest.fn();
  let saved: string | null;

  const show = (instructions: string | null = null) =>
    render(
      <ConversationInstructions
        instructions={instructions}
        room={{
          workspaceUrl: WORKSPACE,
          view: { link: `${LINK}/thread/m1`, label: 'Thread' },
          onError,
        }}
        onSave={onSave}
        onCancel={jest.fn()}
      />
    );
  const button = (name: string) =>
    screen.queryByRole('button', { name: `agent.instructions.room.${name}` });
  const saves = () =>
    jest
      .mocked(invoke)
      .mock.calls.filter(
        ([channel]) => (channel as string) === 'agent/set-room-instructions'
      );

  beforeEach(() => {
    jest.clearAllMocks();
    saved = null;
    jest.mocked(invoke).mockImplementation((async (
      channel: string,
      ...args: string[]
    ) => {
      if (channel === 'agent/set-room-instructions') saved = args[2] || null;
      return saved;
    }) as unknown as typeof invoke);
  });

  it('names the room, and saves a default only on a click on its button', async () => {
    show();
    const room = await screen.findByText(NAME);
    expect(room.tagName).toBe('BDI');
    expect(button('save')).toBeDisabled();
    expect(button('remove')).toBeNull();

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Be short.' },
    });
    expect(saves()).toEqual([]);

    await userEvent.click(button('save') as HTMLElement);
    expect(saves()).toEqual([
      ['agent/set-room-instructions', WORKSPACE, LINK, 'Be short.'],
    ]);
    await waitFor(() => expect(button('remove')).toBeInTheDocument());
    expect(button('save')).toBeDisabled();
    // The open conversation keeps its own text.
    expect(onSave).not.toHaveBeenCalled();
  });

  it('shows the saved default and removes it', async () => {
    saved = 'Be short.';
    show('Answer in one word.');
    expect(await screen.findByText('Be short.')).toBeInTheDocument();

    await userEvent.click(button('remove') as HTMLElement);
    expect(saves()).toEqual([
      ['agent/set-room-instructions', WORKSPACE, LINK, ''],
    ]);
    await waitFor(() => expect(button('save')).toBeEnabled());
    expect(screen.queryByText('Be short.')).toBeNull();
  });

  it('keeps showing the default that a failed click did not remove', async () => {
    saved = 'Be short.';
    show();
    await screen.findByText('Be short.');
    jest
      .mocked(invoke)
      .mockRejectedValueOnce(
        new Error(
          "Error invoking remote method 'agent/set-room-instructions': Error: offline"
        )
      );
    await userEvent.click(button('remove') as HTMLElement);
    expect(await screen.findByText('Be short.')).toBeInTheDocument();
    expect(onError).toHaveBeenCalledWith('offline');
  });

  it('keeps the default of the room that opens while a save of another room runs', async () => {
    const OTHER = `${WORKSPACE}channel/other`;
    let endSave: (value: string) => void = () => undefined;
    jest.mocked(invoke).mockImplementation(((
      channel: string,
      _url: string,
      link: string
    ) => {
      if (channel === 'agent/set-room-instructions') {
        return new Promise((resolve) => {
          endSave = resolve;
        });
      }
      return Promise.resolve(link === OTHER ? 'Default of other.' : null);
    }) as unknown as typeof invoke);
    const editor = (link: string) => (
      <ConversationInstructions
        instructions='Be short.'
        room={{
          workspaceUrl: WORKSPACE,
          view: { link, label: 'Room' },
          onError,
        }}
        onSave={onSave}
        onCancel={jest.fn()}
      />
    );
    const { rerender } = render(editor(LINK));
    await waitFor(() => expect(button('save')).toBeEnabled());
    await userEvent.click(button('save') as HTMLElement);
    rerender(editor(OTHER));
    await screen.findByText('Default of other.');

    await act(async () => endSave('Be short.'));
    expect(screen.getByText('Default of other.')).toBeInTheDocument();
    expect(button('save')).toBeEnabled();
  });

  it('offers nothing with no room, as with the switch off', () => {
    render(
      <ConversationInstructions
        instructions={null}
        onSave={jest.fn()}
        onCancel={jest.fn()}
      />
    );
    expect(button('save')).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
    // Other conversations get the text only from a default, and there is none here.
    expect(
      screen.getByText(/^agent\.instructions\.description /)
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/agent\.instructions\.descriptionInRoom/)
    ).toBeNull();
  });

  it('says that other conversations get the text only from a default, when the room part is shown', async () => {
    show();
    expect(
      await screen.findByText(/^agent\.instructions\.descriptionInRoom /)
    ).toBeInTheDocument();
    expect(screen.queryByText(/^agent\.instructions\.description /)).toBeNull();
  });
});

describe('ConversationInstructionsChip', () => {
  it('shows a labelled chip that opens the editor', async () => {
    const onClick = jest.fn();
    render(<ConversationInstructionsChip onClick={onClick} />);
    const chip = screen.getByRole('button', {
      name: 'agent.instructions.chip',
    });
    await userEvent.click(chip);
    expect(onClick).toHaveBeenCalled();
  });
});
