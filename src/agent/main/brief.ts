import type {
  AgentDailyBrief,
  AgentEntry,
  AgentProvider,
  AgentScheduledTask,
  AgentSettings,
} from '../common';
import { AGENT_PROVIDERS, ASKS_BEFORE_TOOLS, taskSlots } from '../common';

/** The skill that writes the brief; the user can replace it with their own of the same name. */
export const BRIEF_PROMPT = '/daily-priorities';

/** What a check-in adds to its task, so that its answer says on its last line whether the user must look now. */
export const CHECK_IN_PROMPT =
  'This is a check-in. Read my unread mentions and direct messages, and tell me in a few lines what needs me. Only read. End your answer with one last line: "URGENT: yes" when something needs me within the next hour, otherwise "URGENT: no".';

/** Whether a check-in answer marks something urgent on its last line. */
export const isUrgentAnswer = (text: string) =>
  /^\W*urgent\W*yes\b/i.test(text.trim().split('\n').pop() ?? '');

/** The last answer of a check-in's own turn, and whether the user asked more after it. */
export const checkInTurn = (entries: Pick<AgentEntry, 'kind' | 'text'>[]) => {
  let prompts = 0;
  let answer = '';
  for (const { kind, text } of entries) {
    if (kind === 'user' && ++prompts > 1) return { answer, followedUp: true };
    if (kind === 'agent') answer = text;
  }
  return { answer, followedUp: false };
};

/** Whether a start time of an earlier day waited in a hold, so that it did not pass with its day. */
type WasHeld = (start: Date) => boolean;

const never: WasHeld = () => false;

/**
 * The latest start time that has come: one of today, or one of the last week that waited in a
 * hold. Its own day must be one of `days`, so a start held on Friday night runs on Saturday.
 */
const latestStart = (
  schedule: Pick<AgentScheduledTask, 'days' | 'time' | 'everyHours'>,
  now: Date,
  wasHeld: WasHeld
) => {
  for (let daysAgo = 0; daysAgo <= 7; daysAgo += 1) {
    const day = new Date(now);
    day.setDate(day.getDate() - daysAgo);
    const start =
      schedule.days.includes(day.getDay()) &&
      taskSlots(schedule, day)
        .filter((slot) => slot <= now && (daysAgo === 0 || wasHeld(slot)))
        .pop();
    if (start) return start.getTime();
  }
  return undefined;
};

const WEEKDAYS = [1, 2, 3, 4, 5];

/**
 * Whether the brief should start now: for a weekday, once a day, at its time or later when the
 * app was closed or a hold was on then. A time that had already passed when the user chose it
 * waits a day.
 */
export const isBriefDue = (
  { enabled, time, since }: AgentDailyBrief,
  lastRun: number,
  now: Date,
  wasHeld = never
) => {
  if (!enabled) return false;
  const start = latestStart({ days: WEEKDAYS, time }, now, wasHeld);
  return (
    start !== undefined &&
    start > since &&
    lastRun < start &&
    new Date(lastRun).toDateString() !== now.toDateString()
  );
};

/**
 * The scheduled tasks that should start now: each once at each of its start times on its days,
 * or later when the app was closed or a hold was on then. Missed starts run once. None while
 * their switch is off.
 */
export const dueTasks = (
  { scheduledTasks, scheduledTaskList = [] }: AgentSettings,
  lastRuns: Record<string, number>,
  now: Date,
  wasHeld = never
) =>
  scheduledTasks === false
    ? []
    : scheduledTaskList.filter((task: AgentScheduledTask) => {
        if (task.paused) return false;
        const start = latestStart(task, now, wasHeld);
        return (
          start !== undefined &&
          start > task.since &&
          (lastRuns[task.id] ?? 0) < start
        );
      });

/**
 * The agent of the brief: the user's default, or else another that is on. Nobody watches it
 * start, so it must be one that asks before it acts.
 */
export const briefProvider = ({
  defaultProvider,
  providers,
}: AgentSettings): AgentProvider | undefined =>
  [defaultProvider, ...AGENT_PROVIDERS].find(
    (provider) =>
      ASKS_BEFORE_TOOLS.includes(provider) && providers[provider].enabled
  );

const minutesOf = (time: string) => {
  const [hours, minutes] = time.split(':').map(Number);
  return Number.isInteger(hours) && Number.isInteger(minutes)
    ? hours * 60 + minutes
    : undefined;
};

/**
 * Why the runs that nobody starts (scheduled tasks, the morning brief, watch wakes) wait now:
 * the user paused them all, or it is inside their quiet hours. None while the switch is off.
 */
export const unattendedHold = (
  { unattendedLimits, pauseUnattended, quietHours }: AgentSettings,
  now: Date
): 'paused' | 'quiet' | undefined => {
  if (unattendedLimits === false) return undefined;
  if (pauseUnattended) return 'paused';
  if (!quietHours?.enabled) return undefined;
  const start = minutesOf(quietHours.start);
  const end = minutesOf(quietHours.end);
  if (start === undefined || end === undefined || start === end) {
    return undefined;
  }
  const minute = now.getHours() * 60 + now.getMinutes();
  const isQuiet =
    start < end
      ? minute >= start && minute < end
      : minute >= start || minute < end;
  return isQuiet ? 'quiet' : undefined;
};

/** The last hold that the minute check saw; `until` is absent while it lasts. */
export type AgentHold = {
  reason: 'paused' | 'quiet';
  from: number;
  until?: number;
};

// A start just before the first check of a hold also waits; a late timer can add seconds to a minute.
const HOLD_LEAD_MS = 120_000;

/**
 * The last hold after a check at `now`; `previousCheck` is 0 at the first check of the app. The user ends a pause in the open app, so it lasts until
 * now; quiet hours last until the last check that saw them, as the computer can sleep past them.
 */
export const nextHold = (
  last: AgentHold | undefined,
  reason: AgentHold['reason'] | undefined,
  now: number,
  previousCheck: number
): AgentHold | undefined => {
  const isOpen = last && last.until === undefined;
  if (!reason) {
    if (!isOpen) return last;
    const until =
      last.reason === 'paused' ? now : Math.max(last.from, previousCheck);
    return { ...last, until };
  }
  if (isOpen && last.reason === reason) return last;
  return {
    reason,
    from: isOpen ? last.from : Math.max(previousCheck, now - HOLD_LEAD_MS),
  };
};

/**
 * Tells which start times waited: those in the last hold, and those in last night's quiet hours,
 * which count also when the app was closed or the computer slept. None while the switch is off.
 */
export const heldStarts =
  (settings: AgentSettings, last: AgentHold | undefined, now: Date): WasHeld =>
  (start) => {
    const { unattendedLimits, quietHours } = settings;
    if (unattendedLimits === false) return false;
    if (
      last &&
      start.getTime() >= last.from &&
      start.getTime() <= (last.until ?? now.getTime())
    ) {
      return true;
    }
    if (!quietHours?.enabled) return false;
    const from = minutesOf(quietHours.start);
    const until = minutesOf(quietHours.end);
    if (from === undefined || until === undefined || from <= until) {
      return false;
    }
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    return (
      start.toDateString() === yesterday.toDateString() &&
      start.getHours() * 60 + start.getMinutes() >= from
    );
  };
