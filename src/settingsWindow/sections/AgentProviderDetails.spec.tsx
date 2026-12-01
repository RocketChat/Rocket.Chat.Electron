import { invoke } from '../../ipc/renderer';
import { render, screen, userEvent } from '../../ui/test-utils';
import {
  AgentProviderDetails,
  resetsIn,
  resetsOn,
} from './AgentProviderDetails';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options ? `${key} ${JSON.stringify(options)}` : key,
    i18n: { language: 'en', changeLanguage: jest.fn() },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

jest.mock('../../ipc/renderer', () => ({
  invoke: jest.fn(),
}));

const invokeMock = invoke as jest.MockedFunction<typeof invoke>;
const key = 'settings.options.agentProvider';

describe('AgentProviderDetails', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('offers the update command of a newer version and copies it', async () => {
    invokeMock.mockResolvedValue({
      provider: 'codex',
      update: { version: '0.173.0', command: 'codex update' },
      usage: null,
    } as never);
    const user = userEvent.setup();
    // After setup, which puts its own clipboard in place.
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(<AgentProviderDetails provider='codex' />);

    expect(await screen.findByText('codex update')).toBeInTheDocument();
    expect(invokeMock).toHaveBeenCalledWith('agent/provider-details', 'codex');
    await user.click(
      screen.getByRole('button', { name: `${key}.update.copy` })
    );
    expect(writeText).toHaveBeenCalledWith('codex update');
    expect(
      screen.getByRole('button', { name: `${key}.update.copied` })
    ).toBeInTheDocument();
  });

  it('shows the part of each limit that is left', async () => {
    invokeMock.mockResolvedValue({
      provider: 'claude',
      update: null,
      usage: [
        { kind: 'weekly', model: 'Opus', usedPercent: 92.4, resetsAt: null },
      ],
    } as never);

    render(<AgentProviderDetails provider='claude' />);

    expect(screen.getByText(`${key}.usage.checking`)).toBeInTheDocument();
    expect(
      await screen.findByText(`${key}.usage.weekly · Opus`)
    ).toBeInTheDocument();
    expect(
      screen.getByText(`${key}.usage.left {"left":8}`)
    ).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(`${key}.usage.resets`))).toBeNull();
  });

  it('shows the last answer while it asks the agent again', async () => {
    const last = {
      provider: 'codex',
      update: null,
      usage: [{ kind: 'weekly', usedPercent: 60, resetsAt: null }],
    };
    let answer: (details: unknown) => void = () => undefined;
    invokeMock.mockImplementation(((channel: string) =>
      channel === 'agent/last-provider-details'
        ? Promise.resolve(last)
        : new Promise((resolve) => {
            answer = resolve;
          })) as never);

    render(<AgentProviderDetails provider='codex' />);

    expect(
      await screen.findByText(`${key}.usage.left {"left":40}`)
    ).toBeInTheDocument();
    expect(screen.queryByText(`${key}.usage.checking`)).toBeNull();
    answer({
      ...last,
      usage: [{ kind: 'weekly', usedPercent: 70, resetsAt: null }],
    });
    expect(
      await screen.findByText(`${key}.usage.left {"left":30}`)
    ).toBeInTheDocument();
  });

  it('says when the login reports no usage', async () => {
    invokeMock.mockRejectedValue(new Error('The agent stopped.'));

    render(<AgentProviderDetails provider='grok' />);

    expect(
      await screen.findByText(`${key}.usage.unavailable`)
    ).toBeInTheDocument();
  });
});

describe('resetsIn', () => {
  const now = Date.parse('2026-11-30T12:00:00Z');

  it.each([
    [3 * 60 * 60_000, 'in 3 hours'],
    [2 * 24 * 60 * 60_000, 'in 2 days'],
    [5 * 60_000, 'in 5 minutes'],
    [0, 'in 1 minute'],
  ])('%d ms from now reads "%s"', (offset, expected) => {
    expect(resetsIn(now + offset, now, 'en')).toBe(expected);
  });
});

describe('resetsOn', () => {
  // Local times, so the day checks hold in every time zone of the CI runners.
  const now = new Date(2026, 11, 1, 10, 0).getTime(); // Tuesday

  it.each([
    [new Date(2026, 11, 1, 15, 45), /^3:45\sPM$/],
    [new Date(2026, 11, 2, 0, 30), /^tomorrow\s12:30\sAM$/],
    [new Date(2026, 11, 6, 9, 0), /^Sun,?\s9:00\sAM$/],
    // Six days or more could share today's weekday, so it names the date.
    [new Date(2026, 11, 8, 9, 0), /^Dec\s8,?\s9:00\sAM$/],
  ])('%s reads %s', (resetsAt, expected) => {
    expect(resetsOn(resetsAt.getTime(), now, 'en')).toMatch(expected);
  });
});
