import type { AgentEntry } from '../../../agent/common';
import { render, screen } from '../../test-utils';
import { PermissionRow } from './PermissionRow';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, string>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
    i18n: { language: 'en' },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
  Trans: () => null,
}));

const entryOf = (data: Record<string, unknown>): AgentEntry => ({
  kind: 'permission',
  ref: 'permission:R1',
  text: 'execute',
  data: {
    status: 'waiting',
    options: [{ optionId: 'once', kind: 'allow_once', name: 'Allow once' }],
    ...data,
  },
  createdAt: 0,
});

describe('PermissionRow', () => {
  it('shows a question as equal options, and names the one picked by its id', () => {
    const options = [
      ...['Alpha', 'Beta'].map((name, index) => ({
        optionId: `choice:${index}`,
        kind: 'allow_once',
        name,
      })),
      { optionId: 'skip', kind: 'reject_once', name: 'Skip' },
    ];
    const { rerender } = render(
      <PermissionRow
        entry={entryOf({ options })}
        isResponding={false}
        onRespond={jest.fn()}
      />
    );
    expect(
      screen.getAllByRole('button').map(({ textContent }) => textContent)
    ).toEqual(['Alpha', 'Beta', 'Skip']);
    for (const name of ['Alpha', 'Beta']) {
      expect(screen.getByRole('button', { name })).not.toHaveClass(
        'rcx-button--primary'
      );
    }

    rerender(
      <PermissionRow
        entry={entryOf({ options, status: 'allow_once', chosen: 'choice:1' })}
        isResponding={false}
        onRespond={jest.fn()}
      />
    );
    expect(
      screen.getByText('agent.permission.answered {"option":"Beta"}')
    ).toBeInTheDocument();
  });

  it('keeps Allow as the default answer of a permission', () => {
    render(
      <PermissionRow
        entry={entryOf({})}
        isResponding={false}
        onRespond={jest.fn()}
      />
    );
    expect(screen.getByRole('button', { name: 'Allow once' })).toHaveClass(
      'rcx-button--primary'
    );
  });

  it('shows a short label for the always answer and keeps its full name as a tooltip', () => {
    const name = "Yes, and don't ask again for Search commands";
    render(
      <PermissionRow
        entry={entryOf({
          options: [{ optionId: 'always', kind: 'allow_always', name }],
        })}
        isResponding={false}
        onRespond={jest.fn()}
      />
    );

    expect(
      screen.getByRole('button', { name: 'agent.permission.alwaysAllow' })
    ).toHaveAttribute('title', name);
  });

  it("shows the message of a send, not the agent's title", () => {
    render(
      <PermissionRow
        entry={entryOf({ send: { text: 'Hello team' } })}
        isResponding={false}
        onRespond={jest.fn()}
      />
    );

    expect(
      screen.getByText('agent.permission.send {"text":"Hello team"}')
    ).toBeInTheDocument();
    expect(screen.queryByText('execute')).not.toBeInTheDocument();
  });

  it('shows the code of a send whose message it cannot read', () => {
    render(
      <PermissionRow
        entry={entryOf({ send: { code: 'await send(note);' } })}
        isResponding={false}
        onRespond={jest.fn()}
      />
    );

    expect(
      screen.getByText('agent.tool.label.sendMessage')
    ).toBeInTheDocument();
    expect(screen.getByText('await send(note);')).toBeInTheDocument();
  });

  it('names the room a send goes to', () => {
    render(
      <PermissionRow
        entry={entryOf({ send: { text: 'Hello team', room: 'General' } })}
        isResponding={false}
        onRespond={jest.fn()}
      />
    );

    expect(
      screen.getByText(
        'agent.permission.sendTo {"text":"Hello team","room":"General"}'
      )
    ).toBeInTheDocument();
  });

  it("shows the agent's title for any other question", () => {
    render(
      <PermissionRow
        entry={entryOf({})}
        isResponding={false}
        onRespond={jest.fn()}
      />
    );

    expect(screen.getByText('execute')).toBeInTheDocument();
  });
});
