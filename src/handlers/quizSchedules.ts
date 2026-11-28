import { Temporal } from "temporal-polyfill";
import type { QuizSchedule } from "../quizConfig.interfaces.ts";

/** A schedule's start is still started if the timer runs up to this late, such as after a cold start. */
export const StartWindow = Temporal.Duration.from({ minutes: 15 });

/** Discord events are created this far ahead of the quiz. Instants only add exact units, so a week is 168 hours. */
export const EventLead = Temporal.Duration.from({ hours: 7 * 24 });

/** How long the Discord event says the quiz lasts. */
export const EventDuration = Temporal.Duration.from({ minutes: 30 });

/**
 * Reads a schedule's "HH:MM" UTC time. A single-digit hour such as "7:05" is accepted, which ISO time strings are not.
 *
 * @param timeUtc - The time.
 * @returns The time of day, or undefined if it is not a valid time.
 */
export function parseTime(timeUtc: string): Temporal.PlainTime | undefined {
  const match = /^(\d{1,2}):(\d{2})$/.exec(timeUtc.trim());
  if (!match) return undefined;
  try {
    return Temporal.PlainTime.from({ hour: Number(match[1]), minute: Number(match[2]) }, { overflow: "reject" });
  } catch {
    return undefined;
  }
}

/**
 * Finds the start times of a schedule between two moments, inclusive.
 *
 * @param schedule - The schedule.
 * @param from - The earliest start.
 * @param to - The latest start.
 * @returns The start times in order.
 */
export function startsBetween(schedule: QuizSchedule, from: Temporal.Instant, to: Temporal.Instant): Temporal.Instant[] {
  const time = parseTime(schedule.timeUtc);
  if (!time || schedule.daysOfWeek.length === 0) return [];

  const starts: Temporal.Instant[] = [];
  const last = to.toZonedDateTimeISO("UTC").toPlainDate();
  for (let day = from.toZonedDateTimeISO("UTC").toPlainDate(); Temporal.PlainDate.compare(day, last) <= 0; day = day.add({ days: 1 })) {
    // Temporal counts Monday as 1 and Sunday as 7; schedules count Sunday as 0.
    if (!schedule.daysOfWeek.includes(day.dayOfWeek % 7)) continue;
    const start = day.toZonedDateTime({ timeZone: "UTC", plainTime: time }).toInstant();
    if (Temporal.Instant.compare(start, from) >= 0 && Temporal.Instant.compare(start, to) <= 0) {
      starts.push(start);
    }
  }
  return starts;
}

/**
 * Reads a stored ISO time.
 *
 * @param value - The time, if any.
 * @returns The instant, or the epoch when unset.
 */
function storedInstant(value: string | undefined): Temporal.Instant {
  return value ? Temporal.Instant.from(value) : Temporal.Instant.fromEpochMilliseconds(0);
}

/**
 * Finds the start that is due now and has not run.
 *
 * @param schedule - The schedule.
 * @param now - The current time.
 * @returns The due start time, or undefined.
 */
export function dueStart(schedule: QuizSchedule, now: Temporal.Instant): Temporal.Instant | undefined {
  const lastRun = storedInstant(schedule.lastRunUtc);
  return startsBetween(schedule, now.subtract(StartWindow), now).findLast((start) => Temporal.Instant.compare(start, lastRun) > 0);
}

/**
 * Finds the next start that needs a Discord event created.
 *
 * @param schedule - The schedule.
 * @param now - The current time.
 * @returns The next start without an event, or undefined.
 */
export function startNeedingEvent(schedule: QuizSchedule, now: Temporal.Instant): Temporal.Instant | undefined {
  if (!schedule.createDiscordEvent) return undefined;
  const next = startsBetween(schedule, now.add({ minutes: 1 }), now.add(EventLead))[0];
  if (next === undefined) return undefined;
  return Temporal.Instant.compare(next, storedInstant(schedule.eventCreatedForUtc)) > 0 ? next : undefined;
}
