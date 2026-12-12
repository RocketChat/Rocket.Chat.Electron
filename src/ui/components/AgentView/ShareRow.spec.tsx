import { invoke } from '../../../ipc/renderer';
import {
  act,
  fireEvent,
  renderWithStore,
  screen,
  waitFor,
} from '../../test-utils';
import { ShareRow } from './ShareRow';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: { room?: string }) =>
      values?.room ? `${key} ${values.room}` : key,
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

jest.mock('../../../ipc/renderer', () => ({ invoke: jest.fn() }));

const rooms = [
  { kind: 'room', id: 'R1', name: 'general', type: 'c' },
  { kind: 'room', id: 'R2', name: 'release-talk', type: 'p' },
];

const renderRow = async (proposeText: () => Promise<void>) => {
  jest.mocked(invoke).mockImplementation(((channel: string, ...args: any[]) => {
    if (channel === 'agent/propose-text') return proposeText();
    return Promise.resolve(
      channel === 'agent/search-mentions'
        ? rooms.filter(({ name }) => name.includes(args[2]))
        : null
    );
  }) as typeof invoke);
  const onClose = jest.fn();
  const onError = jest.fn();
  renderWithStore(
    <ShareRow
      conversationId='c1'
      workspaceUrl='https://chat.example.com/'
      text='The answer'
      onError={onError}
      onClose={onClose}
    />
  );
  await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2));
  return { input: screen.getByRole('combobox'), onClose, onError };
};

describe('ShareRow', () => {
  it('puts the answer on a card for the room picked with the keyboard', async () => {
    const { input, onClose, onError } = await renderRow(async () => undefined);
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: '#release talk' } });
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        'agent/search-mentions',
        'https://chat.example.com/',
        'room',
        'release-talk'
      )
    );
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' });
    });

    expect(invoke).toHaveBeenCalledWith(
      'agent/propose-text',
      'c1',
      'R2',
      'The answer'
    );
    expect(onClose).toHaveBeenCalledWith(true);
    expect(onError).not.toHaveBeenCalled();
  });

  it('stays open with an error when the room takes no message, and closes on Escape', async () => {
    const { input, onClose, onError } = await renderRow(() =>
      Promise.reject(new Error('not a member'))
    );
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' });
    });
    expect(onError).toHaveBeenCalledWith('agent.share.failed #general');
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledWith(false);
  });
});
