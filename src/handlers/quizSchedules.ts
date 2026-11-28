import type { QuizSchedule } from "../quizConfig.interfaces.ts";

/** A schedule's start is still started if the timer runs up to this late, such as after a cold start. */
export const StartWindowMs = 15 * 60_000;

/** Discord events are created this far ahead of the quiz. */
export const EventLeadMs = 7 * 24 * 60 * 60_000;

/** How long the Discord event says the quiz lasts. */
export const EventDurationMs = 30 * 60_000;

const DayMs = 86_400_000;

/**
 * Reads a schedule's "HH:MM" UTC time.
 *
 * @param timeUtc - The time.
 * @returns Hours and minutes, or undefined if it is not a valid time.
 */
export function parseTime(timeUtc: string): { hours: number; minutes: number } | undefined {
  const match = /^(\d{1,2}):(\d{2})$/.exec(timeUtc.trim());
  if (!match) return undefined;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours < 24 && minutes < 60 ? { hours, minutes } : undefined;
}

/**
 * Finds the start times of a schedule between two moments, inclusive.
 *
 * @param schedule - The schedule.
 * @param from - The earliest start, in milliseconds since the epoch.
 * @param to - The latest start.
 * @returns The start times in order.
 */
export function startsBetween(schedule: QuizSchedule, from: number, to: number): number[] {
  const time = parseTime(schedule.timeUtc);
  if (!time || schedule.daysOfWeek.length === 0) return [];

  const starts: number[] = [];
  const firstDay = new Date(from);
  firstDay.setUTCHours(0, 0, 0, 0);
  for (let dayStart = firstDay.getTime(); dayStart <= to; dayStart += DayMs) {
    const day = new Date(dayStart);
    const start = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), time.hours, time.minutes);
    if (start >= from && start <= to && schedule.daysOfWeek.includes(day.getUTCDay())) {
      starts.push(start);
    }
  }
  return starts;
}

/**
 * Finds the start that is due now and has not run.
 *
 * @param schedule - The schedule.
 * @param now - The current time, in milliseconds since the epoch.
 * @returns The due start time, or undefined.
 */
export function dueStart(schedule: QuizSchedule, now: number): number | undefined {
  const lastRun = schedule.lastRunUtc ? Date.parse(schedule.lastRunUtc) : 0;
  return startsBetween(schedule, now - StartWindowMs, now).findLast((start) => start > lastRun);
}

/**
 * Finds the next start that needs a Discord event created.
 *
 * @param schedule - The schedule.
 * @param now - The current time, in milliseconds since the epoch.
 * @returns The next start without an event, or undefined.
 */
export function startNeedingEvent(schedule: QuizSchedule, now: number): number | undefined {
  if (!schedule.createDiscordEvent) return undefined;
  const next = startsBetween(schedule, now + 60_000, now + EventLeadMs)[0];
  if (next === undefined) return undefined;
  const created = schedule.eventCreatedForUtc ? Date.parse(schedule.eventCreatedForUtc) : 0;
  return next > created ? next : undefined;
}
