import { describe, expect, it } from "vitest";
import { dueStart, parseTime, startNeedingEvent, startsBetween } from "../../src/handlers/quizSchedules.ts";
import type { QuizSchedule } from "../../src/quizConfig.interfaces.ts";

// 2026-11-30 is a Monday.
const monday = (time: string): number => Date.parse(`2026-11-30T${time}:00Z`);
const day = 86_400_000;

const schedule = (extra: Partial<QuizSchedule> = {}): QuizSchedule => ({
  scheduleId: "s1",
  bankName: "Trivia",
  channelId: "c1",
  daysOfWeek: [1, 3],
  timeUtc: "19:30",
  ...extra,
});

const iso = (ms: number | undefined): string | undefined => (ms === undefined ? undefined : new Date(ms).toISOString());

describe("quizSchedules", () => {
  it("reads HH:MM times", () => {
    expect(parseTime("7:05")).toEqual({ hours: 7, minutes: 5 });
    expect(parseTime("24:00")).toBeUndefined();
    expect(parseTime("12:60")).toBeUndefined();
    expect(parseTime("noon")).toBeUndefined();
  });

  it("lists starts on the chosen days", () => {
    const starts = startsBetween(schedule(), monday("00:00"), monday("00:00") + 7 * day);
    expect(starts.map(iso)).toEqual(["2026-11-30T19:30:00.000Z", "2026-12-02T19:30:00.000Z"]);
  });

  it("counts Sunday as day 0", () => {
    const sunday = startsBetween(schedule({ daysOfWeek: [0] }), monday("00:00"), monday("00:00") + 7 * day);
    expect(sunday.map(iso)).toEqual(["2026-12-06T19:30:00.000Z"]);
  });

  it("lists nothing without days or a valid time", () => {
    expect(startsBetween(schedule({ daysOfWeek: [] }), 0, Date.now())).toEqual([]);
    expect(startsBetween(schedule({ timeUtc: "x" }), 0, Date.now())).toEqual([]);
  });

  it("starts a quiz that is due and has not run, up to fifteen minutes late", () => {
    expect(dueStart(schedule(), monday("19:29"))).toBeUndefined();
    expect(dueStart(schedule(), monday("19:30"))).toBe(monday("19:30"));
    expect(dueStart(schedule(), monday("19:44"))).toBe(monday("19:30"));
    expect(dueStart(schedule(), monday("19:46"))).toBeUndefined();
    expect(dueStart(schedule({ lastRunUtc: "2026-11-30T19:31:00Z" }), monday("19:35"))).toBeUndefined();
    expect(dueStart(schedule({ daysOfWeek: [2] }), monday("19:30"))).toBeUndefined();
  });

  it("creates the Discord event once for the next start within a week", () => {
    const withEvents = schedule({ createDiscordEvent: true });
    expect(startNeedingEvent(schedule(), monday("10:00"))).toBeUndefined();
    expect(startNeedingEvent(withEvents, monday("10:00"))).toBe(monday("19:30"));
    const created = { ...withEvents, eventCreatedForUtc: "2026-11-30T19:30:00.000Z" };
    expect(startNeedingEvent(created, monday("10:00"))).toBeUndefined();
    // After Monday's quiz has started, Wednesday's is next.
    expect(iso(startNeedingEvent(created, monday("20:00")))).toBe("2026-12-02T19:30:00.000Z");
  });
});
