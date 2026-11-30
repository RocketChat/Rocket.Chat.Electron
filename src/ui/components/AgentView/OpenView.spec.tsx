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
  const { view, removeView } = useOpenView(WORKSPACE);
  return view ? <OpenViewChip view={view} onRemove={removeView} /> : null;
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
  const chip = () => screen.queryByRole('button');
  return { navigate, chip };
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

  it('leaves out a removed room until another room opens', () => {
    const { navigate, chip } = renderAt(`${WORKSPACE}channel/general`);

    fireEvent.click(chip() as HTMLElement);
    expect(chip()).toBeNull();
    navigate(`${WORKSPACE}channel/random`);
    expect(chip()).toHaveTextContent('random');
    navigate(`${WORKSPACE}channel/general`);
    expect(chip()).toHaveTextContent('general');
  });
});
