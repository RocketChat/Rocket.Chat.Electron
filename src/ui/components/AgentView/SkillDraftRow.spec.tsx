import { fireEvent } from '@testing-library/react';

import type { AgentEntry } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import { renderWithStore, screen, userEvent } from '../../test-utils';
import { SkillDraftRow } from './SkillDraftRow';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));
jest.mock('../../../ipc/renderer', () => ({ invoke: jest.fn() }));

const entryOf = (isSaved = false): AgentEntry => ({
  kind: 'skill',
  ref: 'skill:S1',
  text: 'Find spam.',
  data: { name: 'clean-up-spam', description: 'Finds spam', isSaved },
  createdAt: 0,
});
const field = (name: string) =>
  screen.getByLabelText(`agent.skillDraft.${name}`);
const save = () =>
  screen.queryByRole('button', { name: 'agent.skillDraft.save' });

describe('SkillDraftRow', () => {
  beforeEach(() => {
    jest
      .mocked(invoke)
      .mockReset()
      .mockResolvedValue(true as never);
  });

  it('saves nothing until the click, then the skill as the user edited it', async () => {
    renderWithStore(<SkillDraftRow entry={entryOf()} conversationId='C1' />);
    fireEvent.change(field('name'), { target: { value: 'no-spam' } });
    fireEvent.change(field('instructions'), { target: { value: 'Mine.' } });
    expect(invoke).not.toHaveBeenCalled();

    await userEvent.setup().click(save() as HTMLElement);

    expect(jest.mocked(invoke).mock.calls).toEqual([
      [
        'agent/save-skill',
        'C1',
        'S1',
        { name: 'no-spam', description: 'Finds spam', instructions: 'Mine.' },
      ],
    ]);
  });

  it('asks for another name when the name is taken, and keeps the edit', async () => {
    jest.mocked(invoke).mockResolvedValue(false as never);
    renderWithStore(<SkillDraftRow entry={entryOf()} conversationId='C2' />);
    fireEvent.change(field('name'), { target: { value: 'compact' } });

    await userEvent.setup().click(save() as HTMLElement);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'agent.skillDraft.taken'
    );
    expect(field('name')).toHaveValue('compact');
    expect(save()).toBeEnabled();
  });

  it('is read-only after the save', () => {
    renderWithStore(
      <SkillDraftRow entry={entryOf(true)} conversationId='C3' />
    );

    expect(save()).toBeNull();
    expect(field('instructions')).toHaveAttribute('readonly');
    expect(screen.getByRole('status')).toHaveTextContent(
      'agent.skillDraft.saved'
    );
  });
});
