import type {
  AgentAboutUserRooms,
  AgentEntry,
  AgentEntryPatch as EntryPatch,
} from '../../../agent/common';

/** Applies one streamed change: a patch updates the row with its ref, or adds a row. */
export const applyEntryPatch = (
  entries: AgentEntry[],
  patch: EntryPatch,
  now: number = Date.now()
): AgentEntry[] => {
  const index = entries.findIndex(({ ref }) => ref === patch.ref);
  if (index === -1) {
    return [
      ...entries,
      {
        kind: patch.kind,
        ref: patch.ref,
        text: patch.text,
        data: patch.data,
        createdAt: now,
      },
    ];
  }
  const entry = entries[index];
  const updated: AgentEntry =
    patch.mode === 'append'
      ? {
          ...entry,
          text: entry.text + patch.text,
          data: patch.data ?? entry.data,
        }
      : { ...entry, kind: patch.kind, text: patch.text, data: patch.data };
  return [...entries.slice(0, index), updated, ...entries.slice(index + 1)];
};

export type ToolData = {
  status?: 'pending' | 'in_progress' | 'completed' | 'failed' | string;
  kind?: string;
  input?: string;
  /** The room the result names, for a read by room ID. */
  room?: string;
  error?: string;
  startedAt?: number;
  endedAt?: number;
};

// The room of a workspace link, so a message or thread link matches the view of its room.
const roomKeyOf = (url: string): string | undefined => {
  try {
    const { origin, pathname } = new URL(url);
    return `${origin}${pathname.replace(/\/thread\/[^/]+\/?$/, '')}`;
  } catch {
    return undefined;
  }
};

/**
 * Names the room of each workspace link that a tool opened from the view that the user's
 * messages carried. A direct message has no name in the workspace, only in the view.
 */
export const withViewRooms = (entries: AgentEntry[]): AgentEntry[] => {
  const labels = new Map<string, string>();
  return entries.map((entry) => {
    const view = (entry.data as { view?: { link?: string; label?: string } })
      ?.view;
    const key = view?.link && roomKeyOf(view.link);
    if (entry.kind === 'user' && key && view?.label)
      labels.set(key, view.label);
    const data = entry.data as ToolData | undefined;
    if (entry.kind !== 'tool' || data?.room || !data?.input) return entry;
    let url: unknown;
    try {
      ({ url } = JSON.parse(data.input));
    } catch {
      return entry;
    }
    const room = typeof url === 'string' && labels.get(roomKeyOf(url) ?? '');
    return room ? { ...entry, data: { ...data, room } } : entry;
  });
};

export type TranscriptItem =
  | { entry: AgentEntry }
  | { tools: AgentEntry[] }
  | { work: TranscriptItem[]; ms: number; failed: number };

const isDoneTool = ({ kind, data }: AgentEntry) =>
  kind === 'tool' && (data as ToolData | undefined)?.status === 'completed';

/** Folds each run of 2 or more successful tool calls into one item; failed and running calls stay alone. */
export const groupToolRuns = (entries: AgentEntry[]): TranscriptItem[] => {
  const items: TranscriptItem[] = [];
  let run: AgentEntry[] = [];
  const flush = () => {
    if (run.length >= 2) items.push({ tools: run });
    else run.forEach((entry) => items.push({ entry }));
    run = [];
  };
  for (const entry of entries) {
    if (isDoneTool(entry)) {
      run.push(entry);
      continue;
    }
    flush();
    items.push({ entry });
  }
  flush();
  return items;
};

const isFailedTool = ({ kind, data }: AgentEntry) =>
  kind === 'tool' && (data as ToolData | undefined)?.status === 'failed';

// A step that the user allowed is part of the work. A refusal, and a message that went out as
// the user, stay in view.
const isAllowedStep = ({ kind, data }: AgentEntry) => {
  const { status, send } = (data ?? {}) as PermissionData;
  return (
    kind === 'permission' &&
    !send &&
    (status === 'allow_once' || status === 'allow_always')
  );
};

// What a finished turn folds away: everything but the prompt, the answer, the permission rows
// that stay in view and the tool calls that did not end.
const isFoldableWork = (entry: AgentEntry) =>
  entry.kind === 'thought' ||
  entry.kind === 'agent' ||
  isDoneTool(entry) ||
  isAllowedStep(entry);

const foldTurn = (turn: AgentEntry[], isDone: boolean): TranscriptItem[] => {
  const answerIndex = turn.map(({ kind }) => kind).lastIndexOf('agent');
  const work = turn.filter(
    (entry, index) =>
      index !== answerIndex &&
      // The agent answered after this failure, so it found another way.
      (isFoldableWork(entry) || (isFailedTool(entry) && index < answerIndex))
  );
  if (
    !isDone ||
    answerIndex === -1 ||
    !work.some(({ kind }) => kind === 'tool' || kind === 'thought')
  ) {
    return groupToolRuns(turn);
  }
  // The work time ends when the answer starts, or when a later tool call ends.
  const end = Math.max(
    turn[answerIndex].createdAt,
    ...work.map(({ data }) => (data as ToolData | undefined)?.endedAt ?? 0)
  );
  const rest = turn.filter((entry) => !work.includes(entry));
  const fold: TranscriptItem = {
    work: groupToolRuns(work),
    ms: end - turn[0].createdAt,
    failed: work.filter(isFailedTool).length,
  };
  // Notes about the turn, such as a new model, stay with the prompt, above the work.
  let atPrompt = rest[0]?.kind === 'user' ? 1 : 0;
  while (atPrompt > 0 && rest[atPrompt]?.kind === 'note') atPrompt += 1;
  return [
    ...rest.slice(0, atPrompt).map((entry) => ({ entry })),
    fold,
    ...rest.slice(atPrompt).map((entry) => ({ entry })),
  ];
};

// Claude also sends the raw text of a failure as an answer; the error row keeps it under "Details".
const withoutErrorEcho = (entries: AgentEntry[]) => {
  const errors = entries.filter(({ kind }) => kind === 'error');
  return entries.filter(
    (entry) =>
      entry.kind !== 'agent' ||
      !entry.text.trim() ||
      !errors.some(
        (error) =>
          error.createdAt >= entry.createdAt &&
          error.text.endsWith(entry.text.trim())
      )
  );
};

// The prompt after it names the rooms that the user chose.
const isAnsweredRooms = ({ kind, data }: AgentEntry) =>
  kind === 'aboutUserRooms' &&
  (data as AgentAboutUserRooms).status === 'started';

/** Folds each finished turn's work into one "Worked for" item above its answer; the running turn shows its tool runs. */
export const foldTurns = (
  entries: AgentEntry[],
  isWorking: boolean
): TranscriptItem[] => {
  const turns: AgentEntry[][] = [];
  for (const entry of entries) {
    if (isAnsweredRooms(entry)) continue;
    if (entry.kind === 'user' || turns.length === 0) turns.push([]);
    turns[turns.length - 1].push(entry);
  }
  return turns.flatMap((turn, index) =>
    foldTurn(withoutErrorEcho(turn), !isWorking || index < turns.length - 1)
  );
};

export type PermissionData = {
  status?: string;
  /** The option the user picked. */
  chosen?: string;
  /** A question about a message that goes out as the user. */
  send?: { text?: string; code?: string; room?: string };
  /** The tool call that asks a form question. */
  toolCallId?: string;
  /** The text the user typed as the answer to a question. */
  answer?: string;
  /** The place of a form question among the questions of its form, and its earlier answer. */
  step?: { index: number; total: number; selected?: string };
  options?: {
    optionId: string;
    kind: 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always';
    name: string;
    _meta?: { description?: string; navigation?: boolean } | null;
  }[];
};

/** A question offers several answers of one kind, in the agent's order, and none is the default. */
export const isQuestion = (data: PermissionData): boolean =>
  (data.options ?? []).filter(({ kind }) => kind === 'allow_once').length > 1;

/** The question that waits for the user's answer; it docks above the composer. */
export const waitingQuestionOf = (
  entries: AgentEntry[]
): AgentEntry | undefined =>
  entries.find(
    ({ kind, data }) =>
      kind === 'permission' &&
      (data as PermissionData | undefined)?.status === 'waiting' &&
      isQuestion(data as PermissionData)
  );

/** The transcript without the docked question and the progress line of its tool call, which repeats it. */
export const withoutDockedQuestion = (
  entries: AgentEntry[],
  question: AgentEntry | undefined
): AgentEntry[] => {
  if (!question) return entries;
  // A form question's tool call ID is the asking tool call's ID and the question's index.
  const toolCallId = (question.data as PermissionData).toolCallId?.replace(
    /:\d+$/,
    ''
  );
  return entries.filter(
    (entry) => entry !== question && entry.ref !== `tool:${toolCallId}`
  );
};

/**
 * The transcript without the question cards that the user left with Previous or Next, and
 * without an earlier answer to a question that the user answered again.
 */
export const withoutRevisitedQuestions = (
  entries: AgentEntry[]
): AgentEntry[] => {
  const questionOf = (entry: AgentEntry) => {
    const data = (entry.data ?? {}) as PermissionData;
    return entry.kind === 'permission' && data.toolCallId && isQuestion(data)
      ? data
      : undefined;
  };
  const kept = entries.filter((entry) => {
    const data = questionOf(entry);
    return !data?.options?.some(
      ({ optionId, _meta }) => optionId === data.chosen && _meta?.navigation
    );
  });
  const last = new Map<string, AgentEntry>();
  for (const entry of kept) {
    const toolCallId = questionOf(entry)?.toolCallId;
    if (toolCallId) last.set(toolCallId, entry);
  }
  return kept.filter((entry) => {
    const toolCallId = questionOf(entry)?.toolCallId;
    return !toolCallId || last.get(toolCallId) === entry;
  });
};

const PERMISSION_REF_PREFIX = 'permission:';

/** The request a permission row answers; its ref carries the request id. */
export const permissionRequestId = (ref: string | null): string | null =>
  ref?.startsWith(PERMISSION_REF_PREFIX)
    ? ref.slice(PERMISSION_REF_PREFIX.length)
    : null;

const RISK_ORDER = [
  'reject_always',
  'reject_once',
  'allow_once',
  'allow_always',
];

/** Safest choice first, so the riskiest button is the farthest from a stray click. */
export const sortPermissionOptions = <T extends { kind: string }>(
  options: T[]
): T[] =>
  [...options].sort(
    (a, b) => RISK_ORDER.indexOf(a.kind) - RISK_ORDER.indexOf(b.kind)
  );

const TITLE_LENGTH = 60;

/** The title a new conversation gets from its first prompt: one line, cut after a whole word. */
export const conversationTitle = (text: string): string => {
  const line = text.trim().replace(/\s+/g, ' ');
  if (line.length <= TITLE_LENGTH) return line;
  const space = line.lastIndexOf(' ', TITLE_LENGTH - 1);
  return `${line.slice(0, space > 0 ? space : TITLE_LENGTH - 1)}…`;
};

/** The time a running turn has taken, as m:ss, such as 0:42 or 12:05. */
export const formatTurnElapsed = (ms: number): string => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
};

/** When the running turn started: the time of the last message the user sent. */
export const turnStartedAt = (entries: AgentEntry[]): number | undefined => {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    if (entries[index].kind === 'user') return entries[index].createdAt;
  }
  return undefined;
};

/** A note has no author: it shows as a line across the conversation. */
export type TranscriptAuthor = 'user' | 'agent' | 'note';

export type TranscriptMessageLayout = {
  item: TranscriptItem;
  author: TranscriptAuthor;
  createdAt: number;
  /** The first item of a day, which gets a divider with the date. */
  startsDay: boolean;
  /** It follows an item of the same author on the same day, so it shows no avatar and no header. */
  sequential: boolean;
};

const firstEntry = (item: TranscriptItem): AgentEntry | undefined => {
  if ('entry' in item) return item.entry;
  if ('tools' in item) return item.tools[0];
  return item.work.length > 0 ? firstEntry(item.work[0]) : undefined;
};

/** Lays the transcript out as the messages of a room: an author for each item, grouped by author and by day. */
export const layoutMessages = (
  items: TranscriptItem[]
): TranscriptMessageLayout[] => {
  let previous: { author: TranscriptAuthor; day: string } | null = null;
  return items.map((item) => {
    const entry = firstEntry(item);
    const author: TranscriptAuthor =
      entry?.kind === 'user' || entry?.kind === 'note' ? entry.kind : 'agent';
    const createdAt = entry?.createdAt ?? 0;
    const day = new Date(createdAt).toDateString();
    const startsDay = previous?.day !== day;
    const sequential = !startsDay && previous?.author === author;
    previous = { author, day };
    return { item, author, createdAt, startsDay, sequential };
  });
};
