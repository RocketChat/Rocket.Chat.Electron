import userEvent from '@testing-library/user-event';

import en from '../../i18n/en.i18n.json';
import { rootReducer } from '../../store/rootReducer';
import { renderWithStore, screen, within } from '../../ui/test-utils';
import { AgentSection } from './AgentSection';

// The real English text: these specs check what the user reads.
jest.mock('react-i18next', () => {
  const strings = jest.requireActual('../../i18n/en.i18n.json');
  const t = (key: string, options: Record<string, unknown> = {}) => {
    const text = key
      .split('.')
      .reduce<any>((node, part) => node?.[part], strings);
    return typeof text === 'string'
      ? text.replace(/{{(\w+)}}/g, (_, name) => String(options[name]))
      : key;
  };
  return {
    useTranslation: () => ({
      t,
      i18n: { language: 'en', changeLanguage: jest.fn() },
    }),
    Trans: ({ children }: { children: React.ReactNode }) => children,
    initReactI18next: { type: '3rdParty', init: () => {} },
  };
});

jest.mock('../../ipc/renderer', () => ({
  invoke: jest.fn((channel: string) =>
    Promise.resolve(channel === 'agent/provider-status' ? [] : undefined)
  ),
}));

const TITLE = en.settings.options.agentUnattendedLimits.title;

const show = async (settings: Record<string, unknown> = {}) => {
  const result = renderWithStore(<AgentSection />, {
    preloadedState: {
      agentSettings: {
        ...rootReducer(undefined, { type: '@@INIT' } as never).agentSettings,
        ...settings,
      },
    },
  });
  await screen.findByRole('checkbox', { name: TITLE });
  return result;
};

const night = { enabled: true, start: '22:00', end: '07:00' };

describe('AgentUnattendedLimits', () => {
  it('nests two independent switches in a group under one title', async () => {
    const { store } = await show({ quietHours: night });
    const group = within(screen.getByRole('group', { name: TITLE }));

    expect(group.getAllByRole('checkbox')).toHaveLength(2);
    await userEvent.click(group.getByLabelText('Pause all'));

    expect(store.getState().agentSettings).toMatchObject({
      pauseUnattended: true,
      quietHours: night,
    });
    expect(group.getByLabelText('Quiet hours')).toBeEnabled();
  });

  it('shows neither switch while the feature is off', async () => {
    await show({ unattendedLimits: false, quietHours: night });

    expect(screen.queryByLabelText('Pause all')).toBeNull();
    expect(screen.queryByLabelText('Quiet hours')).toBeNull();
  });

  it('disables the times and says why while Pause all is on', async () => {
    await show({ quietHours: night, pauseUnattended: true });

    expect(screen.getByLabelText('From')).toBeDisabled();
    expect(screen.getByLabelText('Until')).toBeDisabled();
    expect(
      screen.getByText(/times are off because Pause all is on/)
    ).toBeInTheDocument();
    // Run now still works, so no text may say that nothing runs.
    expect(screen.queryByText(/nothing runs/i)).toBeNull();
  });

  it('gives the same times back when Pause all goes off', async () => {
    const times = { enabled: true, start: '21:15', end: '06:45' };
    const { store } = await show({ quietHours: times });

    await userEvent.click(screen.getByLabelText('Pause all'));
    expect(screen.getByLabelText('From')).toBeDisabled();
    await userEvent.click(screen.getByLabelText('Pause all'));

    expect(screen.getByLabelText('From')).toBeEnabled();
    expect(screen.getByLabelText('From')).toHaveValue('21:15');
    expect(screen.getByLabelText('Until')).toHaveValue('06:45');
    expect(screen.queryByText(/times are off/)).toBeNull();
    expect(store.getState().agentSettings.quietHours).toEqual(times);
  });

  it('says once what is held, above both switches', async () => {
    await show({ quietHours: night, pauseUnattended: true });

    const section = screen.getByRole('group', { name: TITLE }).parentElement;
    expect(section?.textContent?.match(/morning brief/gi)).toHaveLength(1);
  });

  it('leaves the times open while Pause all is off', async () => {
    await show({ quietHours: night });

    expect(screen.getByLabelText('From')).toBeEnabled();
    expect(screen.getByLabelText('Until')).toBeEnabled();
    expect(screen.queryByText(/times are off/)).toBeNull();
  });

  it('names what waits, and says that Send later messages do not', async () => {
    await show();

    expect(
      screen.getByText(/scheduled tasks, the morning brief and watch alerts/i)
    ).toHaveTextContent('Send later messages are not held');
  });

  it.each([
    ['22:00', '07:00', '10:00 PM to 7:00 AM the next day'],
    ['12:00', '13:30', '12:00 PM to 1:30 PM'],
  ])('reads the range %s-%s as "%s"', async (start, end, text) => {
    await show({ quietHours: { enabled: true, start, end } });

    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('shows no range when both times are the same, as nothing is held then', async () => {
    await show({ quietHours: { enabled: true, start: '08:00', end: '08:00' } });

    expect(screen.queryByText(/8:00 AM to/)).toBeNull();
  });
});
