import type {
  AgentDailyBrief,
  AgentProvider,
  AgentScheduledTask,
  AgentSettings,
} from '../common';
import { AGENT_PROVIDERS, ASKS_BEFORE_TOOLS } from '../common';

/** The skill that writes the brief; the user can replace it with their own of the same name. */
export const BRIEF_PROMPT = '/daily-priorities';

/** What a check-in adds to its task, so that its answer says on its last line whether the user must look now. */
export const CHECK_IN_PROMPT =
  'This is a check-in. Read my unread mentions and direct messages, and tell me in a few lines what needs me. Only read. End your answer with one last line: "URGENT: yes" when something needs me within the next hour, otherwise "URGENT: no".';

/** Whether a check-in answer marks something urgent on its last line. */
export const isUrgentAnswer = (text: string) =>
  /^\W*urgent\W*yes\b/i.test(text.trim().split('\n').pop() ?? '');

/**
 * Whether today's brief should start now: on a weekday, once a day, at its time or later when
 * the app was closed then. A time that had already passed when the user chose it waits a day.
 */
export const isBriefDue = (
  { enabled, time, since }: AgentDailyBrief,
  lastRun: number,
  now: Date
) => {
  const [hours, minutes] = time.split(':').map(Number);
  if (!enabled || !Number.isInteger(hours) || !Number.isInteger(minutes)) {
    return false;
  }
  const isWeekend = now.getDay() === 0 || now.getDay() === 6;
  const start = new Date(now).setHours(hours, minutes, 0, 0);
  return (
    !isWeekend &&
    now.getTime() >= start &&
    start > since &&
    new Date(lastRun).toDateString() !== now.toDateString()
  );
};

/**
 * The scheduled tasks that should start now: each once a day, on its days, at its time or later
 * when the app was closed then. None while their switch is off.
 */
export const dueTasks = (
  { scheduledTasks, scheduledTaskList = [] }: AgentSettings,
  lastRuns: Record<string, number>,
  now: Date
) =>
  scheduledTasks === false
    ? []
    : scheduledTaskList.filter(
        ({ id, days, time, paused, since }: AgentScheduledTask) => {
          const [hours, minutes] = time.split(':').map(Number);
          if (paused || !Number.isInteger(hours) || !Number.isInteger(minutes))
            return false;
          const start = new Date(now).setHours(hours, minutes, 0, 0);
          return (
            days.includes(now.getDay()) &&
            now.getTime() >= start &&
            start > since &&
            (lastRuns[id] ?? 0) < start
          );
        }
      );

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
