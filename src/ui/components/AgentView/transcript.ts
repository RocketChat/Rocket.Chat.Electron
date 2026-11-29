import type {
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

export type TranscriptItem = { entry: AgentEntry } | { tools: AgentEntry[] };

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

export type PermissionData = {
  status?: string;
  options?: {
    optionId: string;
    kind: 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always';
    name: string;
  }[];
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

/** The title a new conversation gets from its first prompt. */
export const conversationTitle = (text: string): string =>
  text.trim().replace(/\s+/g, ' ').slice(0, 60);
