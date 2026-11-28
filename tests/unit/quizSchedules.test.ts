import { describe, expect, it } from "vitest";
import { Temporal } from "temporal-polyfill";
import { dueStart, parseTime, startNeedingEvent, startsBetween } from "../../src/handlers/quizSchedules.ts";
import type { QuizSchedule } from "../../src/quizConfig.interfaces.ts";

// 2026-11-30 is a Monday.
const monday = (time: string): Temporal.Instant => Temporal.Instant.from(`2026-11-30T${time}:00Z`);

const schedule = (extra: Partial<QuizSchedule> = {}): QuizSchedule => ({
  scheduleId: "s1",
  bankName: "Trivia",
  channelId: "c1",
  daysOfWeek: [1, 3],
  timeUtc: "19:30",
  ...extra,
});

const text = (instant: Temporal.Instant | undefined): string | undefined => instant?.toString();

describe("quizSchedules", () => {
  it("reads HH:MM times", () => {
    expect(parseTime("7:05")?.toString()).toBe("07:05:00");
    expect(parseTime("24:00")).toBeUndefined();
    expect(parseTime("12:60")).toBeUndefined();
    expect(parseTime("noon")).toBeUndefined();
  });

  it("lists starts on the chosen days", () => {
    const starts = startsBetween(schedule(), monday("00:00"), monday("00:00").add({ hours: 24 * 7 }));
    expect(starts.map(text)).toEqual(["2026-11-30T19:30:00Z", "2026-12-02T19:30:00Z"]);
  });

  it("counts Sunday as day 0", () => {
    const sunday = startsBetween(schedule({ daysOfWeek: [0] }), monday("00:00"), monday("00:00").add({ hours: 24 * 7 }));
    expect(sunday.map(text)).toEqual(["2026-12-06T19:30:00Z"]);
  });

  it("lists nothing without days or a valid time", () => {
    const now = Temporal.Now.instant();
    expect(startsBetween(schedule({ daysOfWeek: [] }), now.subtract({ hours: 48 }), now)).toEqual([]);
    expect(startsBetween(schedule({ timeUtc: "x" }), now.subtract({ hours: 48 }), now)).toEqual([]);
  });

  it("starts a quiz that is due and has not run, up to fifteen minutes late", () => {
    expect(dueStart(schedule(), monday("19:29"))).toBeUndefined();
    expect(text(dueStart(schedule(), monday("19:30")))).toBe("2026-11-30T19:30:00Z");
    expect(text(dueStart(schedule(), monday("19:44")))).toBe("2026-11-30T19:30:00Z");
    expect(dueStart(schedule(), monday("19:46"))).toBeUndefined();
    expect(dueStart(schedule({ lastRunUtc: "2026-11-30T19:31:00Z" }), monday("19:35"))).toBeUndefined();
    expect(dueStart(schedule({ daysOfWeek: [2] }), monday("19:30"))).toBeUndefined();
  });

  it("creates the Discord event once for the next start within a week", () => {
    const withEvents = schedule({ createDiscordEvent: true });
    expect(startNeedingEvent(schedule(), monday("10:00"))).toBeUndefined();
    expect(text(startNeedingEvent(withEvents, monday("10:00")))).toBe("2026-11-30T19:30:00Z");
    const created = { ...withEvents, eventCreatedForUtc: "2026-11-30T19:30:00Z" };
    expect(startNeedingEvent(created, monday("10:00"))).toBeUndefined();
    // After Monday's quiz has started, Wednesday's is next.
    expect(text(startNeedingEvent(created, monday("20:00")))).toBe("2026-12-02T19:30:00Z");
    // A schedule with no days has no start to make an event for.
    expect(startNeedingEvent(schedule({ createDiscordEvent: true, daysOfWeek: [] }), monday("10:00"))).toBeUndefined();
  });

  it("reads times stored by the earlier Date-based code", () => {
    // Saved schedules may hold toISOString() output with milliseconds.
    expect(dueStart(schedule({ lastRunUtc: "2026-11-30T19:31:00.000Z" }), monday("19:35"))).toBeUndefined();
  });
});
