import { act, fireEvent } from '@testing-library/react';

import type { AgentSavedNote } from '../../agent/common';
import { invoke } from '../../ipc/renderer';
import type { Server } from '../../servers/common';
import { rootReducer } from '../../store/rootReducer';
import { renderWithStore, screen, within } from '../../ui/test-utils';
import { AgentSection } from './AgentSection';
import { UNDO_DELETE_MS } from './undoDelete';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count?: number }) =>
      options?.count === undefined ? key : `${key}:${options.count}`,
    i18n: { language: 'en', changeLanguage: jest.fn() },
  }),
  Trans: ({ children }: { children: React.ReactNode }) => children,
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

jest.mock('../../ipc/renderer', () => ({
  invoke: jest.fn(),
}));

beforeEach(() => {
  (invoke as jest.Mock).mockReset();
  (invoke as jest.Mock).mockImplementation((channel: string) =>
    Promise.resolve(channel === 'agent/provider-status' ? [] : undefined)
  );
});

// The section's IPC answers settle before the assertions.
const settle = () => act(() => Promise.resolve());

const schedule = () =>
  screen.queryByRole('button', {
    name: 'settings.options.agentScheduledTasks.schedule',
  });

describe('AgentSection cut answers', () => {
  const name = 'settings.options.agentResumeOnStart.title';

  it('offers Resume cut answers on start, off until the user turns it on', async () => {
    const { store } = renderWithStore(<AgentSection />);
    await settle();

    const toggle = screen.getByRole<HTMLInputElement>('checkbox', { name });
    expect(toggle.checked).toBe(false);
    act(() => toggle.click());
    expect(store.getState().agentSettings.resumeOnStart).toBe(true);
  });

  it('shortens long conversations from 50% until the user chooses a smaller share', async () => {
    const { store } = renderWithStore(<AgentSection />);
    await act(async () => undefined);
    const select = screen.getByRole('combobox', {
      name: /agentCompactShare\.title/,
    });
    expect(select).toHaveTextContent('50%');
    fireEvent.click(select);
    fireEvent.click(await screen.findByRole('option', { name: '10%' }));
    expect(store.getState().agentSettings.compactShare).toBe(0.1);
  });

  it('hides it while Continue cut answers is off', async () => {
    renderWithStore(<AgentSection />, {
      preloadedState: {
        agentSettings: {
          ...rootReducer(undefined, { type: '@@INIT' } as never).agentSettings,
          resumeTurns: false,
        },
      },
    });
    await settle();

    expect(screen.queryByRole('checkbox', { name })).toBeNull();
  });
});

describe('AgentSection conversation list', () => {
  it('has Mark as unread on until the user turns it off', async () => {
    const { store } = renderWithStore(<AgentSection />);
    await settle();

    const toggle = within(
      screen.getByRole('group', {
        name: 'settings.options.agentGroups.experimentalList',
      })
    ).getByRole<HTMLInputElement>('checkbox', {
      name: 'settings.options.agentMarkUnread.title',
    });
    expect(toggle.checked).toBe(true);
    act(() => toggle.click());
    expect(store.getState().agentSettings.markUnread).toBe(false);
  });
});

describe('AgentSection quote of the selected text', () => {
  it('is on until the user turns it off', async () => {
    const { store } = renderWithStore(<AgentSection />);
    await settle();

    const toggle = within(
      screen.getByRole('group', {
        name: 'settings.options.agentGroups.experimentalList',
      })
    ).getByRole<HTMLInputElement>('checkbox', {
      name: 'settings.options.agentQuoteSelection.title',
    });
    expect(toggle.checked).toBe(true);
    act(() => toggle.click());
    expect(store.getState().agentSettings.quoteSelection).toBe(false);
  });
});

describe('AgentSection layout', () => {
  it('names the workspace switches once, under the headings of the access menu', async () => {
    renderWithStore(<AgentSection />);
    await settle();

    const messages = screen.getByRole('group', {
      name: 'agent.runtimeMode.messages.title',
    });
    expect(
      within(messages).getByRole('checkbox', {
        name: 'settings.options.agentDraftTool.title',
      })
    ).toBeInTheDocument();
    const actions = screen.getByRole('group', {
      name: 'agent.runtimeMode.actions.title',
    });
    expect(
      within(actions)
        .getAllByRole<HTMLInputElement>('checkbox')
        .map((box) => box.labels?.[0]?.textContent)
    ).toEqual(
      ['personal', 'membership', 'rooms'].map(
        (group) => `agent.runtimeMode.actions.${group}.label`
      )
    );
  });

  it('nests Only when it needs me under Choose agent notifications', async () => {
    renderWithStore(<AgentSection />);
    await settle();

    expect(
      within(
        screen.getByRole('group', {
          name: 'settings.options.agentNotificationChoice.title',
        })
      ).getByRole('checkbox', {
        name: 'settings.options.agentNotifyOnlyWhenNeeded.title',
      })
    ).toBeInTheDocument();
  });

  it('puts each experimental switch in a titled part of the group', async () => {
    renderWithStore(<AgentSection />);
    await settle();

    const parts = [
      'experimentalPrompts',
      'experimentalConversation',
      'experimentalList',
      'experimentalBackground',
      'experimentalTools',
    ].map((part) =>
      screen.getByRole('group', {
        name: `settings.options.agentGroups.${part}`,
      })
    );
    expect(
      within(parts[4]).getByRole('checkbox', {
        name: 'settings.options.agentMcpServers.title',
      })
    ).toBeInTheDocument();
  });
});

describe('AgentSection scheduled tasks', () => {
  it('shows Schedule a task while the switch is on', async () => {
    renderWithStore(<AgentSection />);
    await settle();

    expect(schedule()).not.toBeNull();
  });

  it('hides the task list and Schedule a task with the switch off', async () => {
    renderWithStore(<AgentSection />, {
      preloadedState: {
        agentSettings: {
          ...rootReducer(undefined, { type: '@@INIT' } as never).agentSettings,
          scheduledTasks: false,
        },
      },
    });
    await settle();

    expect(schedule()).toBeNull();
  });
});

describe('AgentSection workspace of a scheduled task', () => {
  const name = 'settings.options.agentTaskWorkspace.title';
  const runsIn = () =>
    screen.queryByText('settings.options.agentScheduledTasks.runsIn');

  it('shows the workspace of each task until the user turns the switch off', async () => {
    (invoke as jest.Mock).mockImplementation((channel: string) =>
      Promise.resolve(channel === 'agent/provider-status' ? [] : {})
    );
    const agentCredentials = { oauth: {} } as Server['agentCredentials'];
    const { store } = renderWithStore(<AgentSection />, {
      preloadedState: {
        servers: [
          { url: 'https://a.example/', title: 'Alpha', agentCredentials },
          { url: 'https://b.example/', title: 'Beta', agentCredentials },
        ],
        agentSettings: {
          ...rootReducer(undefined, { type: '@@INIT' } as never).agentSettings,
          scheduledTaskList: [
            { id: 't', prompt: '/brief', days: [1], time: '09:00', since: 0 },
          ],
        },
      },
    });
    await settle();

    const toggle = screen.getByRole<HTMLInputElement>('checkbox', { name });
    expect(toggle.checked).toBe(true);
    expect(runsIn()).not.toBeNull();

    act(() => toggle.click());

    expect(store.getState().agentSettings.taskWorkspace).toBe(false);
    expect(runsIn()).toBeNull();
  });
});

describe('AgentSection starters of a scheduled task', () => {
  const name = 'settings.options.agentScheduledTaskStarters.title';
  const starter = () =>
    screen.queryByRole('button', {
      name: 'settings.options.agentScheduledTasks.starters.endOfDay',
    });

  it('offers the starters in the add form until the user turns the switch off', async () => {
    const { store } = renderWithStore(<AgentSection />);
    await settle();

    const toggle = screen.getByRole<HTMLInputElement>('checkbox', { name });
    expect(toggle.checked).toBe(true);
    act(() => schedule()!.click());
    expect(starter()).not.toBeNull();

    act(() => toggle.click());

    expect(store.getState().agentSettings.scheduledTaskStarters).toBe(false);
    expect(starter()).toBeNull();
  });

  it('shows no starters in the add form with the switch off', async () => {
    renderWithStore(<AgentSection />, {
      preloadedState: {
        agentSettings: {
          ...rootReducer(undefined, { type: '@@INIT' } as never).agentSettings,
          scheduledTaskStarters: false,
        },
      },
    });
    await settle();

    act(() => schedule()!.click());
    expect(starter()).toBeNull();
    expect(
      screen.getByRole('button', {
        name: 'settings.options.agentScheduledTasks.add',
      })
    ).toBeTruthy();
  });
});

describe('AgentSection memories', () => {
  const withAboutUser = (aboutUser: string, aboutUserSavedAt?: number) => ({
    preloadedState: {
      agentSettings: {
        ...rootReducer(undefined, { type: '@@INIT' } as never).agentSettings,
        aboutUser,
        aboutUserSavedAt,
      },
    },
  });
  const deleteButton = () =>
    screen.queryByRole('button', {
      name: 'settings.options.agentMemories.delete',
    });

  it('lists the saved "How I work" with its date and a Delete button', async () => {
    renderWithStore(
      <AgentSection />,
      withAboutUser('Write short.', Date.UTC(2026, 11, 19, 12))
    );
    await settle();

    const item = screen.getByLabelText(
      'settings.options.agentMemories.aboutUser'
    );
    expect(item.textContent).toContain('Write short.');
    expect(item.textContent).toContain(
      'settings.options.agentMemories.savedAt'
    );
    expect(deleteButton()).not.toBeNull();
    expect(
      screen.queryByText('settings.options.agentMemories.empty')
    ).toBeNull();
  });

  it('deletes it from the settings, so the next conversation starts without it', async () => {
    const { store } = renderWithStore(
      <AgentSection />,
      withAboutUser('Write short.', 1)
    );
    await settle();

    act(() => deleteButton()?.click());

    expect(store.getState().agentSettings.aboutUser).toBe('');
    expect(store.getState().agentSettings.aboutUserSavedAt).toBeUndefined();
    expect(
      screen.getByText('settings.options.agentMemories.empty')
    ).toBeTruthy();
  });

  it('says that it remembers nothing when nothing is saved', async () => {
    renderWithStore(<AgentSection />, withAboutUser('   '));
    await settle();

    expect(
      screen.getByText('settings.options.agentMemories.empty')
    ).toBeTruthy();
    expect(deleteButton()).toBeNull();
  });

  const button = (name: string) =>
    screen.queryByRole('button', {
      name: `settings.options.agentMemories.${name}`,
    });

  it('brings the deleted text and its date back with Undo', async () => {
    const { store } = renderWithStore(
      <AgentSection />,
      withAboutUser('Write short.', 1)
    );
    await settle();
    expect(button('undo')).toBeNull();

    act(() => deleteButton()?.click());
    act(() => button('undo')?.click());

    expect(store.getState().agentSettings).toMatchObject({
      aboutUser: 'Write short.',
      aboutUserSavedAt: 1,
    });
    expect(button('undo')).toBeNull();
    expect(deleteButton()).not.toBeNull();
  });

  it('offers Undo for more than 5 seconds, then no more', async () => {
    renderWithStore(<AgentSection />, withAboutUser('Write short.', 1));
    await settle();
    jest.useFakeTimers();
    try {
      act(() => deleteButton()?.click());

      act(() => jest.advanceTimersByTime(5_000));
      expect(button('undo')).not.toBeNull();

      act(() => jest.advanceTimersByTime(UNDO_DELETE_MS - 5_000));
      expect(button('undo')).toBeNull();
      expect(
        screen.getByText('settings.options.agentMemories.empty')
      ).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  describe('saved notes', () => {
    const note = (id: string, text: string) => ({
      id,
      workspaceUrl: 'https://a.example/',
      userId: 'U',
      text,
      savedAt: 1,
    });
    const withNotes = (savedNotes?: boolean) => ({
      preloadedState: {
        servers: [{ url: 'https://a.example/', title: 'Workspace A' }],
        agentSettings: {
          ...rootReducer(undefined, { type: '@@INIT' } as never).agentSettings,
          savedNotes,
          noteList: [note('1', 'Tuesdays'), note('2', 'Berlin')],
        },
      },
    });
    const noteButton = (name: string) =>
      screen.queryByRole('button', {
        name: `settings.options.agentMemories.${name}`,
      });

    it('lists them with their workspace, and edits one', async () => {
      const { store } = renderWithStore(<AgentSection />, withNotes());
      await settle();
      expect(screen.getAllByText(/Workspace A/)).toHaveLength(2);
      expect(
        screen.queryByText('settings.options.agentMemories.empty')
      ).toBeNull();

      act(() => noteButton('editNote: Tuesdays')?.click());
      const field = screen.getByRole('textbox', {
        name: 'settings.options.agentMemories.note',
      });
      fireEvent.change(field, { target: { value: ' Mondays ' } });
      act(() => noteButton('saveNote')?.click());

      expect(
        store
          .getState()
          .agentSettings.noteList?.map((item: AgentSavedNote) => item.text)
      ).toEqual(['Mondays', 'Berlin']);
      expect(document.activeElement).toBe(noteButton('editNote: Mondays'));
    });

    it('deletes one, and Undo brings it back', async () => {
      const { store } = renderWithStore(<AgentSection />, withNotes());
      await settle();
      const texts = () =>
        store
          .getState()
          .agentSettings.noteList?.map((item: AgentSavedNote) => item.text);

      act(() => noteButton('deleteNote: Tuesdays')?.click());
      expect(texts()).toEqual(['Berlin']);
      act(() => noteButton('undo')?.click());
      expect(texts()).toEqual(['Berlin', 'Tuesdays']);
    });

    it('hides and keeps them while the switch is off', async () => {
      const { store } = renderWithStore(<AgentSection />, withNotes());
      await settle();
      const toggle = screen.getByRole<HTMLInputElement>('checkbox', {
        name: 'settings.options.agentSavedNotes.title',
      });
      expect(toggle.checked).toBe(true);

      act(() => toggle.click());

      expect(noteButton('editNote: Tuesdays')).toBeNull();
      expect(
        screen.getByText('settings.options.agentMemories.empty')
      ).toBeTruthy();
      expect(store.getState().agentSettings.noteList).toHaveLength(2);
    });
  });

  it('turns the default instructions of a room off, under the switch that they need', async () => {
    const { store } = renderWithStore(<AgentSection />);
    await settle();
    const toggle = (name: string) =>
      screen.queryByRole<HTMLInputElement>('checkbox', {
        name: `settings.options.${name}.title`,
      });
    expect(toggle('agentRoomInstructions')?.checked).toBe(true);
    act(() => toggle('agentRoomInstructions')?.click());
    expect(store.getState().agentSettings.roomInstructions).toBe(false);

    act(() => toggle('agentConversationInstructions')?.click());
    expect(toggle('agentRoomInstructions')).toBeNull();
  });

  describe('past conversations', () => {
    const withPastConversations = (pastConversations?: boolean) => ({
      preloadedState: {
        servers: [
          { url: 'https://a.example/', title: 'A' },
          { url: 'https://b.example/', title: 'B' },
        ],
        agentSettings: {
          ...rootReducer(undefined, { type: '@@INIT' } as never).agentSettings,
          pastConversations,
        },
      },
    });
    const item = () =>
      screen.queryByLabelText(
        'settings.options.agentMemories.pastConversations'
      );

    beforeEach(() => {
      (invoke as jest.Mock).mockImplementation(
        async (channel: string, url?: string) => {
          if (channel === 'agent/provider-status') return [];
          if (channel !== 'agent/list-conversations') return undefined;
          return url === 'https://a.example/'
            ? [{ id: '1' }, { id: '2' }]
            : [{ id: '3' }];
        }
      );
    });

    it('counts the conversations of each workspace while the search is on', async () => {
      renderWithStore(<AgentSection />, withPastConversations(true));
      await settle();

      expect(item()?.textContent).toContain(
        'settings.options.agentMemories.conversationCount:3'
      );
      expect(
        screen.queryByText('settings.options.agentMemories.empty')
      ).toBeNull();
    });

    it.each([undefined, false])(
      'does not count a conversation that is kept out, with that switch at %s',
      async (keepOut) => {
        (invoke as jest.Mock).mockImplementation(async (channel: string) =>
          channel === 'agent/list-conversations'
            ? [{ id: '1' }, { id: '2', keptOut: true }]
            : []
        );
        const options = withPastConversations(true);
        options.preloadedState.agentSettings.keepOut = keepOut;
        renderWithStore(<AgentSection />, options);
        await settle();

        expect(item()?.textContent).toContain(
          'settings.options.agentMemories.conversationCount:2'
        );
      }
    );

    it('counts again when the user comes back to the settings window', async () => {
      let keptOut: true | undefined;
      (invoke as jest.Mock).mockImplementation(async (channel: string) =>
        channel === 'agent/list-conversations'
          ? [{ id: '1' }, { id: '2', keptOut }]
          : []
      );
      renderWithStore(<AgentSection />, withPastConversations(true));
      await settle();
      expect(item()?.textContent).toContain(
        'settings.options.agentMemories.conversationCount:4'
      );

      keptOut = true;
      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      await settle();

      expect(item()?.textContent).toContain(
        'settings.options.agentMemories.conversationCount:2'
      );
    });

    it('has Keep out of past conversations on until the user turns it off', async () => {
      const { store } = renderWithStore(<AgentSection />);
      await settle();

      const toggle = screen.getByRole<HTMLInputElement>('checkbox', {
        name: 'settings.options.agentKeepOut.title',
      });
      expect(toggle.checked).toBe(true);
      act(() => toggle.click());
      expect(store.getState().agentSettings.keepOut).toBe(false);
    });

    it('shows no count when a workspace does not answer', async () => {
      (invoke as jest.Mock).mockImplementation(async (channel: string) => {
        if (channel === 'agent/list-conversations') throw new Error('closed');
        return channel === 'agent/provider-status' ? [] : undefined;
      });
      renderWithStore(<AgentSection />, withPastConversations(true));
      await settle();

      expect(item()).not.toBeNull();
      expect(item()?.textContent).not.toContain('conversationCount');
    });

    it.each([false, undefined])(
      'is not in the list with the search %s',
      async (pastConversations) => {
        renderWithStore(
          <AgentSection />,
          withPastConversations(pastConversations)
        );
        await settle();

        expect(item()).toBeNull();
        expect(invoke).not.toHaveBeenCalledWith(
          'agent/list-conversations',
          expect.anything()
        );
      }
    );

    it('turns the search off from the list', async () => {
      const { store } = renderWithStore(
        <AgentSection />,
        withPastConversations(true)
      );
      await settle();

      act(() => button('turnOffPastConversations')?.click());

      expect(store.getState().agentSettings.pastConversations).toBe(false);
      expect(item()).toBeNull();
    });
  });
});
