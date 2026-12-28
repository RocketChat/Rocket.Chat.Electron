import { fireEvent } from '@testing-library/react';

import type { AgentAboutUserRooms, AgentMention } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import { render, screen } from '../../test-utils';
import { AboutUserRoomsRow } from './AboutUserRoomsRow';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));
jest.mock('./MentionAvatar', () => ({ MentionAvatar: () => null }));
jest.mock('../../../ipc/renderer', () => ({ invoke: jest.fn() }));

const room = (name: string): AgentMention => ({
  kind: 'room',
  id: name,
  name,
  type: 'c',
});
const ana: AgentMention = {
  kind: 'user',
  id: 'A',
  username: 'ana',
  name: 'Ana',
};

const show = (data: Partial<AgentAboutUserRooms>) =>
  render(
    <AboutUserRoomsRow
      conversationId='C1'
      entry={{
        kind: 'aboutUserRooms',
        ref: 'about-user-rooms',
        text: '',
        data: {
          status: 'choosing',
          workspaceUrl: 'https://chat.example.com/',
          ...data,
        },
        createdAt: 0,
      }}
    />
  );
const started = () =>
  jest
    .mocked(invoke)
    .mock.calls.filter(([channel]) => channel === 'agent/start-about-user');

describe('AboutUserRoomsRow', () => {
  beforeEach(() => {
    jest
      .mocked(invoke)
      .mockReset()
      .mockResolvedValue(undefined as never);
  });

  it('asks for the list once, and offers no start before it comes', () => {
    show({});

    expect(invoke).toHaveBeenCalledWith('agent/load-about-user-rooms', 'C1');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('offers to try again when the list did not load', async () => {
    jest.mocked(invoke).mockRejectedValueOnce(new Error('No answer'));
    show({});

    fireEvent.click(
      await screen.findByRole('button', { name: 'agent.aboutUser.rooms.retry' })
    );

    expect(invoke).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says when the agent did not start, and keeps the choice', async () => {
    jest.mocked(invoke).mockRejectedValueOnce(new Error('Still answering'));
    show({ rooms: [{ mention: room('r1'), messages: 9 }] });

    fireEvent.click(
      screen.getByRole('button', { name: 'agent.aboutUser.rooms.start' })
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'agent.aboutUser.rooms.startFailed'
    );
    expect(screen.getByRole('checkbox', { name: /r1/ })).toBeChecked();
  });

  it('starts with the first five rooms, as the user changed them', () => {
    const names = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'];
    show({
      rooms: names.map((name) => ({ mention: room(name), messages: 9 })),
      others: [room('old'), ana],
    });
    expect(
      screen
        .getAllByRole('checkbox', { name: /r\d/ })
        .map((box) => (box as HTMLInputElement).checked)
    ).toEqual([true, true, true, true, true, false]);

    fireEvent.click(screen.getByRole('checkbox', { name: /r2/ }));
    fireEvent.change(
      screen.getByRole('textbox', { name: 'agent.aboutUser.rooms.add' }),
      { target: { value: 'an' } }
    );
    fireEvent.click(screen.getByRole('button', { name: 'Ana' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'agent.aboutUser.rooms.start' })
    );

    expect(started()).toEqual([
      [
        'agent/start-about-user',
        'C1',
        [room('r1'), room('r3'), room('r4'), room('r5'), ana],
        false,
      ],
    ]);
  });

  it('reads deeply when the user asks for it, and can stop early', () => {
    const { unmount } = show({
      rooms: [{ mention: room('r1'), messages: 9 }],
    });
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'agent.aboutUser.rooms.deep' })
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'agent.aboutUser.rooms.start' })
    );
    expect(started()).toEqual([
      ['agent/start-about-user', 'C1', [room('r1')], true],
    ]);
    unmount();

    show({ status: 'reading', messages: 40 });
    fireEvent.click(
      screen.getByRole('button', { name: 'agent.aboutUser.rooms.useThese' })
    );
    expect(invoke).toHaveBeenCalledWith('agent/stop-about-user-reading', 'C1');
  });

  it('cannot start with nothing chosen', () => {
    show({ rooms: [] });

    expect(
      screen.getByRole('button', { name: 'agent.aboutUser.rooms.start' })
    ).toBeDisabled();
  });
});
