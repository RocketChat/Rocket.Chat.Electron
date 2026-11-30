import { defaultStarterPrompts, starterPromptsToShow } from './starterPrompts';

const t = (key: string) => `translated:${key}`;

describe('starterPromptsToShow', () => {
  it('shows the translated defaults while the user has not set any', () => {
    expect(starterPromptsToShow(undefined, t)).toEqual([
      'translated:agent.starterPrompts.today',
      'translated:agent.starterPrompts.mentions',
      'translated:agent.starterPrompts.missed',
      'translated:agent.starterPrompts.decisions',
    ]);
    expect(defaultStarterPrompts(t)).toEqual(
      starterPromptsToShow(undefined, t)
    );
  });

  it('shows no prompts when the user cleared the list', () => {
    expect(starterPromptsToShow([], t)).toEqual([]);
    expect(starterPromptsToShow([''], t)).toEqual([]);
  });

  it('shows the user prompts, trimmed, once each, without the blank lines', () => {
    expect(
      starterPromptsToShow(
        ['  First prompt ', '', '   ', 'Second', 'First prompt'],
        t
      )
    ).toEqual(['First prompt', 'Second']);
  });
});
