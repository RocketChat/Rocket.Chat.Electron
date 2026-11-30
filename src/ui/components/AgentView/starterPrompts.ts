type Translate = (key: string) => string;

const ROOM_KEYS = ['summary', 'open', 'waiting', 'decisions'] as const;
const WORKSPACE_KEYS = ['today', 'mentions', 'missed', 'decisions'] as const;

/**
 * The prompts a new conversation offers until the user writes their own, in the user's
 * language: about the open room when one goes with the message, else about the workspace.
 */
export const defaultStarterPrompts = (t: Translate, inRoom = true) =>
  inRoom
    ? ROOM_KEYS.map((key) => t(`agent.roomStarterPrompts.${key}`))
    : WORKSPACE_KEYS.map((key) => t(`agent.starterPrompts.${key}`));

/** The prompts to show as chips: the user's own when set, else the defaults, each once and none blank. */
export const starterPromptsToShow = (
  value: string[] | undefined,
  t: Translate,
  inRoom: boolean
) => [
  ...new Set(
    (value ?? defaultStarterPrompts(t, inRoom))
      .map((prompt) => prompt.trim())
      .filter((prompt) => prompt !== '')
  ),
];
