import { readFileSync } from 'fs';
import { join } from 'path';

import { fireEvent, render, screen } from '@testing-library/react';
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';

import type { AgentEntry, AgentErrorKind } from '../../../agent/common';
import { AGENT_PROVIDERS, AGENT_PROVIDER_NAMES } from '../../../agent/common';
import { ErrorRow } from './ErrorRow';

// The real English texts, so that a spec sees the words a user reads.
const english = JSON.parse(
  readFileSync(join(__dirname, '../../../i18n/en.i18n.json'), 'utf8')
);

beforeAll(async () => {
  await i18next.use(initReactI18next).init({
    lng: 'en',
    fallbackLng: 'en',
    resources: { en: { translation: english } },
    interpolation: { escapeValue: false },
    initImmediate: false,
  });
});

// Typed as a record, so that adding an error kind fails to compile until it is listed here.
const ALL_KINDS: Record<AgentErrorKind, true> = {
  login: true,
  model: true,
  token: true,
  access: true,
  mcpOff: true,
  network: true,
  rateLimit: true,
  tooLong: true,
  folder: true,
  workspace: true,
  notice: true,
  other: true,
};
const KINDS = Object.keys(ALL_KINDS) as AgentErrorKind[];

// The kinds whose text names the agent of the conversation.
const NAMED_KINDS: AgentErrorKind[] = [
  'login',
  'model',
  'network',
  'rateLimit',
];

const NON_CLAUDE_AGENTS = AGENT_PROVIDERS.filter((agent) => agent !== 'claude');

const failure = (errorKind: AgentErrorKind): AgentEntry => ({
  kind: 'error',
  ref: 'error:1',
  text: 'raw adapter text',
  data: { errorKind },
  createdAt: 1,
});

const textOf = (errorKind: AgentErrorKind, agent: string) => {
  const { container, unmount } = render(
    <ErrorRow
      entry={failure(errorKind)}
      agent={agent as (typeof AGENT_PROVIDERS)[number]}
    />
  );
  const text = container.textContent ?? '';
  unmount();
  return text;
};

describe('ErrorRow names the agent of the conversation', () => {
  it.each(
    AGENT_PROVIDERS.flatMap((agent) =>
      NAMED_KINDS.map((errorKind) => [agent, errorKind] as const)
    )
  )('%s shows its own name in the %s text', (agent, errorKind) => {
    expect(textOf(errorKind, agent)).toContain(AGENT_PROVIDER_NAMES[agent]);
  });

  it.each(
    NON_CLAUDE_AGENTS.flatMap((agent) =>
      KINDS.map((errorKind) => [agent, errorKind] as const)
    )
  )('%s does not get a text that names Claude (%s)', (agent, errorKind) => {
    expect(textOf(errorKind, agent)).not.toMatch(/claude/i);
  });

  it.each(KINDS)('a removed agent gets a neutral %s text', (errorKind) => {
    const text = textOf(errorKind, 'removedAgent');
    expect(text).not.toMatch(/claude/i);
    for (const name of Object.values(AGENT_PROVIDER_NAMES)) {
      expect(text).not.toContain(name);
    }
  });

  it('keeps Try again and Choose a model working', () => {
    const onRetry = jest.fn();
    const onChooseModel = jest.fn();
    render(
      <ErrorRow
        entry={failure('model')}
        agent='codex'
        onRetry={onRetry}
        onChooseModel={onChooseModel}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Choose a model' }));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onChooseModel).toHaveBeenCalledTimes(1);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
