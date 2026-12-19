import { render, screen, userEvent } from '../../test-utils';
import { ConversationInstructions } from './ConversationInstructions';
import { ConversationInstructionsChip } from './ConversationInstructionsChip';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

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
