import { describe, expect, it } from "vitest";
import { dueStart, parseTime, startNeedingEvent, startsBetween } from "../../src/handlers/quizSchedules.js";
import type { QuizSchedule } from "../../src/quizConfig.interfaces.js";

// 2026-11-30 is a Monday.
const monday = (time: string) => Date.parse(`2026-11-30T${time}:00Z`);

const schedule = (extra: Partial<QuizSchedule> = {}): QuizSchedule => ({
  scheduleId: "s1",
  bankName: "Trivia",
  channelId: "c1",
  daysOfWeek: [1, 3],
  timeUtc: "19:30",
  ...extra,
});

describe("quizSchedules", () => {
  it("reads HH:MM times", () => {
    expect(parseTime("7:05")).toEqual({ hours: 7, minutes: 5 });
    expect(parseTime("24:00")).toBeUndefined();
    expect(parseTime("noon")).toBeUndefined();
  });

  it("lists starts on the chosen days", () => {
    const starts = startsBetween(schedule(), monday("00:00"), monday("00:00") + 7 * 86_400_000);
    expect(starts.map((s) => new Date(s).toISOString())).toEqual(["2026-11-30T19:30:00.000Z", "2026-12-02T19:30:00.000Z"]);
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
    expect(startNeedingEvent({ ...withEvents, eventCreatedForUtc: "2026-11-30T19:30:00.000Z" }, monday("10:00"))).toBeUndefined();
    // After Monday's quiz has started, Wednesday's is next.
    expect(new Date(startNeedingEvent({ ...withEvents, eventCreatedForUtc: "2026-11-30T19:30:00.000Z" }, monday("20:00"))!).toISOString()).toBe(
      "2026-12-02T19:30:00.000Z",
    );
  });
});
