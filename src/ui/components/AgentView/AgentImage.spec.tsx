import { act, fireEvent, render, screen } from '@testing-library/react';

import { invoke } from '../../../ipc/renderer';
import { AgentImage } from './AgentImage';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock('../../../ipc/renderer', () => ({ invoke: jest.fn() }));

const SRC = 'https://files.example.com/a.png';
const loaded = {
  kind: 'loaded',
  dataUrl: 'data:image/png;base64,AA==',
  url: SRC,
  external: true,
  seen: false,
};

describe('AgentImage', () => {
  beforeEach(() => jest.mocked(invoke).mockReset());

  it('keeps an approved image after a remount, with no new approval', async () => {
    jest
      .mocked(invoke)
      .mockImplementation((async (
        _channel: string,
        _id: string,
        _src: string,
        approved: boolean
      ) =>
        approved ? loaded : { kind: 'ask', url: SRC, seen: false }) as never);
    const first = render(<AgentImage conversationId='c1' src={SRC} alt='a' />);
    fireEvent.click(await screen.findByText('agent.image.load'));
    await screen.findByRole('button', { name: 'a' });
    first.unmount();

    render(<AgentImage conversationId='c1' src={SRC} alt='a' />);
    // The stored result draws at once, before any promise settles.
    expect(screen.getByRole('button', { name: 'a' })).toBeTruthy();
    expect(screen.queryByText('agent.image.load')).toBeNull();
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('asks again for an image that failed, on the next mount', async () => {
    jest
      .mocked(invoke)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({
        kind: 'failed',
        url: SRC,
        reason: 'unavailable',
      } as never)
      .mockResolvedValueOnce(loaded as never);
    const src = 'https://chat.example.com/b.png';
    // Offline, then a failed answer: each mount asks again.
    const offline = render(
      <AgentImage conversationId='c1' src={src} alt='b' />
    );
    await screen.findByRole('alert');
    offline.unmount();
    const failed = render(<AgentImage conversationId='c1' src={src} alt='b' />);
    await screen.findByRole('alert');
    failed.unmount();
    render(<AgentImage conversationId='c1' src={src} alt='b' />);
    await act(async () => undefined);
    expect(await screen.findByRole('button', { name: 'b' })).toBeTruthy();
    expect(invoke).toHaveBeenCalledTimes(3);
  });
});
