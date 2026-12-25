import { invoke } from '../../../ipc/renderer';
import { WEBVIEW_DID_NAVIGATE } from '../../actions';
import { act, fireEvent, renderWithStore, screen } from '../../test-utils';
import { OpenViewChip, useOpenView } from './OpenView';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, string>) =>
      options ? `${key} ${JSON.stringify(options)}` : key,
  }),
}));

jest.mock('../../../ipc/renderer', () => ({ invoke: jest.fn() }));

const invokeMock = invoke as jest.MockedFunction<typeof invoke>;
const WORKSPACE = 'https://chat.example.com/';

const Chip = () => {
  const { view, removedView, removeView, restoreView } = useOpenView(WORKSPACE);
  if (view) return <OpenViewChip view={view} onRemove={removeView} />;
  return removedView ? (
    <OpenViewChip view={removedView} onAdd={restoreView} />
  ) : null;
};

const renderAt = (lastPath: string) => {
  const { store } = renderWithStore(<Chip />, {
    preloadedState: {
      servers: [{ url: WORKSPACE, title: 'Chat', lastPath }],
    } as never,
  });
  const navigate = (pageUrl: string) =>
    act(() => {
      store.dispatch({
        type: WEBVIEW_DID_NAVIGATE,
        payload: { url: WORKSPACE, pageUrl },
      });
    });
  // The included chip shows its link as the tooltip; only its cross removes it.
  const chip = () => screen.queryByTitle(/^https:\/\/chat\.example\.com\//);
  const removeButton = () =>
    screen.getByRole('button', { name: /^agent\.view\.remove/ });
  const addChip = () =>
    screen.queryByRole('button', { name: /^agent\.view\.add/ });
  return { navigate, chip, removeButton, addChip };
};

describe('useOpenView', () => {
  beforeEach(() => invokeMock.mockReset());

  it('follows the room and the thread that the workspace view opens', () => {
    const { navigate, chip } = renderAt(`${WORKSPACE}channel/general`);

    expect(chip()).toHaveTextContent('general');
    navigate(`${WORKSPACE}channel/general/thread/T1`);
    expect(chip()).toHaveTextContent('agent.view.thread {"room":"general"}');
    navigate(`${WORKSPACE}home`);
    expect(chip()).toBeNull();
  });

  it('names a direct message by the other person', async () => {
    invokeMock.mockResolvedValue('Marcelo Schmidt' as never);
    const { chip } = renderAt(`${WORKSPACE}direct/ROOMID`);

    expect(chip()).toHaveTextContent('agent.view.direct');
    expect(await screen.findByText('Marcelo Schmidt')).toBeInTheDocument();
    expect(invokeMock).toHaveBeenCalledWith(
      'agent/view-label',
      WORKSPACE,
      `${WORKSPACE}direct/ROOMID`
    );
  });

  it('shows no chip for a room name with a lone percent sign, instead of crashing', () => {
    const { chip } = renderAt(`${WORKSPACE}channel/100%`);

    expect(chip()).toBeNull();
  });

  it('looks up an omnichannel room by its ID, as it does a direct message', async () => {
    invokeMock.mockResolvedValue('Support Queue' as never);
    const { chip } = renderAt(`${WORKSPACE}live/abc123`);

    expect(chip()).toHaveTextContent('agent.view.live');
    expect(await screen.findByText('Support Queue')).toBeInTheDocument();
    expect(invokeMock).toHaveBeenCalledWith(
      'agent/view-label',
      WORKSPACE,
      `${WORKSPACE}live/abc123`
    );
  });

  it('names a discussion, whose link has only an ID, by its title', async () => {
    invokeMock.mockResolvedValue('Release plan' as never);
    const { chip } = renderAt(`${WORKSPACE}group/kTuv4LNi6TnaJp6nk`);

    expect(chip()).toHaveTextContent('kTuv4LNi6TnaJp6nk');
    expect(await screen.findByText('Release plan')).toBeInTheDocument();
  });

  it('leaves out a removed room until another room opens', () => {
    const { navigate, chip, removeButton, addChip } = renderAt(
      `${WORKSPACE}channel/general`
    );

    fireEvent.click(removeButton());
    expect(chip()).toBeNull();
    expect(addChip()).toHaveTextContent('general');
    navigate(`${WORKSPACE}channel/random`);
    expect(chip()).toHaveTextContent('random');
    navigate(`${WORKSPACE}channel/general`);
    expect(chip()).toHaveTextContent('general');
  });

  it('adds the removed room back from its dimmed chip', () => {
    const { chip, removeButton, addChip } = renderAt(
      `${WORKSPACE}channel/general`
    );

    fireEvent.click(removeButton());
    fireEvent.click(addChip() as HTMLElement);
    expect(chip()).toHaveTextContent('general');
    expect(addChip()).toBeNull();
  });

  it('keeps the room when the chip itself is clicked', () => {
    const { chip, removeButton } = renderAt(`${WORKSPACE}channel/general`);

    fireEvent.click(chip() as HTMLElement);
    expect(chip()).toHaveTextContent('general');
    expect(removeButton()).toBeInTheDocument();
  });
});
