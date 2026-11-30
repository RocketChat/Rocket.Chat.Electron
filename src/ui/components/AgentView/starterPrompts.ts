type Translate = (key: string) => string;

const DEFAULT_KEYS = ['today', 'mentions', 'missed', 'decisions'] as const;

/** The prompts a new conversation offers until the user writes their own, in the user's language. */
export const defaultStarterPrompts = (t: Translate) =>
  DEFAULT_KEYS.map((key) => t(`agent.starterPrompts.${key}`));

/** The prompts to show as chips: the user's own when set, else the defaults, each once and none blank. */
export const starterPromptsToShow = (
  value: string[] | undefined,
  t: Translate
) => [
  ...new Set(
    (value ?? defaultStarterPrompts(t))
      .map((prompt) => prompt.trim())
      .filter((prompt) => prompt !== '')
  ),
];
