import { defaultStarterPrompts, starterPromptsToShow } from './starterPrompts';

const t = (key: string) => `translated:${key}`;

describe('starterPromptsToShow', () => {
  it('shows the translated room defaults while a room goes with the message', () => {
    expect(starterPromptsToShow(undefined, t, true)).toEqual([
      'translated:agent.roomStarterPrompts.summary',
      'translated:agent.roomStarterPrompts.open',
      'translated:agent.roomStarterPrompts.waiting',
      'translated:agent.roomStarterPrompts.decisions',
    ]);
    expect(defaultStarterPrompts(t)).toEqual(
      starterPromptsToShow(undefined, t, true)
    );
  });

  it('shows the translated workspace defaults when no room goes with the message', () => {
    expect(starterPromptsToShow(undefined, t, false)).toEqual([
      'translated:agent.starterPrompts.today',
      'translated:agent.starterPrompts.mentions',
      'translated:agent.starterPrompts.missed',
      'translated:agent.starterPrompts.decisions',
    ]);
  });

  it('shows the user prompts in a room and outside one', () => {
    expect(starterPromptsToShow(['Mine'], t, true)).toEqual(['Mine']);
    expect(starterPromptsToShow(['Mine'], t, false)).toEqual(['Mine']);
  });

  it('shows no prompts when the user cleared the list', () => {
    expect(starterPromptsToShow([], t, true)).toEqual([]);
    expect(starterPromptsToShow([''], t, true)).toEqual([]);
  });

  it('shows the user prompts, trimmed, once each, without the blank lines', () => {
    expect(
      starterPromptsToShow(
        ['  First prompt ', '', '   ', 'Second', 'First prompt'],
        t,
        true
      )
    ).toEqual(['First prompt', 'Second']);
  });
});
