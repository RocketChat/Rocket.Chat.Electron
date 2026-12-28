import type { AgentSavedNote } from '../common';
import { DEFAULT_AGENT_SETTINGS, MAX_NOTE_LENGTH, MAX_NOTES } from '../common';
import { createNoteTools, notesOf } from './notes';

const workspaceUrl = 'https://chat.example.com/';
const note = (changes: Partial<AgentSavedNote> = {}): AgentSavedNote => ({
  id: 'N1',
  workspaceUrl,
  userId: 'U',
  text: 'Releases ship on Tuesdays',
  savedAt: 1,
  ...changes,
});

describe('notesOf', () => {
  it('gives only the notes of this user in this workspace, and none while off', () => {
    const settings = {
      ...DEFAULT_AGENT_SETTINGS,
      noteList: [
        note(),
        note({ id: 'N2', workspaceUrl: 'https://other.example.com/' }),
        note({ id: 'N3', userId: 'V' }),
      ],
    };
    expect(notesOf(settings, workspaceUrl, 'U')).toEqual([note()]);
    expect(
      notesOf({ ...settings, savedNotes: false }, workspaceUrl, 'U')
    ).toBeUndefined();
  });
});

describe('createNoteTools', () => {
  const setup = (saved: AgentSavedNote[] = []) => {
    const state: { notes: AgentSavedNote[] | undefined } = { notes: saved };
    const record = jest.fn();
    const tools = createNoteTools({ notes: () => state.notes, record });
    const propose = async (value: unknown) =>
      JSON.stringify(await tools.call('propose_note', { note: value }));
    return { state, record, propose };
  };

  it('shows the note on one line and says that nothing is saved', async () => {
    const { record, propose } = setup();
    expect(await propose(' Releases ship\n on Tuesdays ')).toContain(
      'Nothing is saved yet'
    );
    expect(record).toHaveBeenCalledWith(
      expect.any(String),
      'Releases ship on Tuesdays'
    );
  });

  it('refuses an empty or long note, a full list, and a call after the switch went off', async () => {
    const { state, record, propose } = setup();
    expect(await propose(' ')).toContain('empty');
    expect(await propose('x'.repeat(MAX_NOTE_LENGTH + 1))).toContain('Shorten');
    state.notes = Array.from({ length: MAX_NOTES }, () => note());
    expect(await propose('One more')).toContain('delete one');
    state.notes = undefined;
    expect(await propose('One more')).toContain('off');
    expect(record).not.toHaveBeenCalled();
  });
});
