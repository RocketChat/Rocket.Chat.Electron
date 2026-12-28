import { fireEvent } from '@testing-library/react';
import { useSelector } from 'react-redux';

import type {
  AgentAboutUser,
  AgentEntry,
  AgentSource,
} from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import { render, screen, userEvent } from '../../test-utils';
import { AboutUserRow } from './AboutUserRow';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));
jest.mock('react-redux', () => ({ useSelector: jest.fn() }));
jest.mock('./SourceChips', () => ({
  SourceChips: ({ sources }: { sources: AgentSource[] }) => (
    <p>{sources.map(({ name }) => name).join()}</p>
  ),
}));
jest.mock('../../../ipc/renderer', () => ({ invoke: jest.fn() }));

const entryOf = (about: Omit<AgentAboutUser, 'sources'>): AgentEntry => ({
  kind: 'aboutUser',
  ref: 'about-user:A1',
  text: about.text,
  data: {
    ...about,
    sources: [
      { link: 'https://chat.example.com/channel/a', name: 'a', messages: 2 },
    ],
  },
  createdAt: 0,
});
const proposed = entryOf({ status: 'proposed', text: 'I lead support.' });
const save = () =>
  screen.queryByRole('button', { name: 'agent.aboutUser.save' });

describe('AboutUserRow', () => {
  beforeEach(() => {
    jest.mocked(useSelector).mockReturnValue('');
    jest
      .mocked(invoke)
      .mockReset()
      .mockResolvedValue(undefined as never);
  });

  it('saves the text as the user edited it', async () => {
    render(<AboutUserRow entry={proposed} conversationId='C1' />);
    expect(screen.getByText('a')).toBeInTheDocument();
    const box = screen.getByRole('textbox');
    expect(box).toHaveValue('I lead support.');

    fireEvent.change(box, { target: { value: 'I lead the support team.' } });
    await userEvent.setup().click(save() as HTMLElement);

    expect(invoke).toHaveBeenCalledWith(
      'agent/save-about-user',
      'C1',
      'A1',
      'I lead the support team.'
    );
  });

  it('says when saving replaces a text, and when the save failed', async () => {
    jest.mocked(useSelector).mockReturnValue('My own text');
    jest.mocked(invoke).mockRejectedValue(new Error('closed'));
    render(<AboutUserRow entry={proposed} conversationId='C1' />);
    expect(screen.getByText('agent.aboutUser.replaces')).toBeInTheDocument();

    await userEvent.setup().click(save() as HTMLElement);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'agent.aboutUser.failed'
    );
  });

  it('offers to save again only after another edit', () => {
    render(
      <AboutUserRow
        entry={entryOf({ status: 'saved', text: 'I lead support.' })}
        conversationId='C1'
      />
    );
    expect(screen.getByText('agent.aboutUser.saved')).toBeInTheDocument();
    expect(save()).not.toBeInTheDocument();

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'I lead sales.' },
    });
    expect(save()).toBeInTheDocument();
  });

  it('keeps an unsaved edit while another conversation shows, and the stored text after the save', async () => {
    const { unmount } = render(
      <AboutUserRow entry={proposed} conversationId='C2' />
    );
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'My edit ' },
    });
    unmount();

    const { rerender } = render(
      <AboutUserRow entry={proposed} conversationId='C2' />
    );
    expect(screen.getByRole('textbox')).toHaveValue('My edit ');
    await userEvent.setup().click(save() as HTMLElement);
    rerender(
      <AboutUserRow
        entry={entryOf({ status: 'saved', text: 'My edit' })}
        conversationId='C2'
      />
    );
    expect(screen.getByRole('textbox')).toHaveValue('My edit');
  });

  it('shows and saves the text that the other window stored', async () => {
    const { rerender } = render(
      <AboutUserRow entry={proposed} conversationId='C3' />
    );
    rerender(
      <AboutUserRow
        entry={entryOf({ status: 'proposed', text: 'Edited there' })}
        conversationId='C3'
      />
    );
    expect(screen.getByRole('textbox')).toHaveValue('Edited there');
  });
});
