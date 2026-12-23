import { fireEvent } from '@testing-library/react';

import type { AgentEntry, AgentSettings } from '../../../agent/common';
import { DEFAULT_AGENT_SETTINGS } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import { renderWithStore, screen, userEvent } from '../../test-utils';
import { SavedNoteRow } from './SavedNoteRow';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));
jest.mock('../../../ipc/renderer', () => ({ invoke: jest.fn() }));

const entry: AgentEntry = {
  kind: 'savedNote',
  ref: 'saved-note:N1',
  text: 'Releases ship on Tuesdays',
  data: undefined,
  createdAt: 0,
};
const show = (settings: Partial<AgentSettings> = {}, conversationId = 'C1') =>
  renderWithStore(
    <SavedNoteRow entry={entry} conversationId={conversationId} />,
    {
      preloadedState: {
        agentSettings: { ...DEFAULT_AGENT_SETTINGS, ...settings },
      },
    }
  );
const save = () =>
  screen.queryByRole('button', { name: 'agent.savedNote.save' });

describe('SavedNoteRow', () => {
  beforeEach(() => {
    jest
      .mocked(invoke)
      .mockReset()
      .mockResolvedValue(undefined as never);
  });

  it('saves nothing until the click, then the text as the user edited it', async () => {
    show();
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Releases ship on Mondays' },
    });
    expect(invoke).not.toHaveBeenCalled();

    await userEvent.setup().click(save() as HTMLElement);

    expect(jest.mocked(invoke).mock.calls).toEqual([
      ['agent/save-note', 'C1', 'N1', 'Releases ship on Mondays'],
    ]);
  });

  it('says that a saved note is saved, and offers Save again after an edit', () => {
    show(
      {
        noteList: [
          {
            id: 'N1',
            workspaceUrl: 'https://chat.example.com/',
            userId: 'U',
            text: entry.text,
            savedAt: 1,
          },
        ],
      },
      'C2'
    );
    expect(screen.getByText('agent.savedNote.saved')).toBeInTheDocument();
    expect(save()).not.toBeInTheDocument();

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Mine' },
    });
    expect(save()).toBeInTheDocument();
  });

  it('offers no Save while saved notes are off', () => {
    show({ savedNotes: false }, 'C3');
    expect(screen.getByText('agent.savedNote.off')).toBeInTheDocument();
    expect(save()).not.toBeInTheDocument();
  });

  it('says when the save failed', async () => {
    jest.mocked(invoke).mockRejectedValue(new Error('full'));
    show({}, 'C4');
    await userEvent.setup().click(save() as HTMLElement);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'agent.savedNote.failed'
    );
  });
});
