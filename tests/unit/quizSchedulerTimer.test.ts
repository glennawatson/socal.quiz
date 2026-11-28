import { beforeEach, describe, expect, it, vi } from "vitest";
import { Temporal } from "temporal-polyfill";
import { Routes } from "discord-api-types/v10";

const startQuiz = vi.fn();

vi.mock("durable-functions", () => ({
  getClient: vi.fn(),
  input: { durableClient: vi.fn() },
}));

vi.mock("@azure/functions", () => ({ app: { timer: vi.fn() } }));

vi.mock("../../src/util/config.ts", () => ({
  Config: {
    initialize: vi.fn(),
    rest: { post: vi.fn(), get: vi.fn(async () => ({ type: 0, name: "trivia" })) },
    quizManagerFactory: { getQuizManager: vi.fn(async () => ({ startQuiz })) },
    guildQuizConfigStorage: { listGuildConfigs: vi.fn(), getConfig: vi.fn(), upsertConfig: vi.fn() },
  },
}));

import { eventLocation, quizSchedulerTimer, runGuildSchedules } from "../../src/functions/quizSchedulerTimer.ts";
import { Config } from "../../src/util/config.ts";
import type { GuildQuizConfig } from "../../src/quizConfig.interfaces.ts";

const context = { log: vi.fn(), warn: vi.fn(), error: vi.fn() } as never;
// A Monday.
const now = Temporal.Instant.from("2026-11-30T19:32:00Z");

const config = (schedule: Partial<NonNullable<GuildQuizConfig["schedules"]>[number]> = {}): GuildQuizConfig => ({
  guildId: "g",
  scope: "default",
  locale: "fr",
  schedules: [{ scheduleId: "s", bankName: "Daily", channelId: "c", daysOfWeek: [1], timeUtc: "19:30", ...schedule }],
});

describe("quiz scheduler", () => {
  beforeEach(() => vi.clearAllMocks());

  it("starts a due quiz with its question count and records the run", async () => {
    const schedules = await runGuildSchedules(config({ questionCount: 1 }), now, context);

    expect(startQuiz).toHaveBeenCalledWith({
      guildId: "g",
      channelId: "c",
      bankName: "Daily",
      randomCount: 1,
      shuffle: true,
      locale: "fr",
    });
    expect(schedules![0]!.lastRunUtc).toBe("2026-11-30T19:32:00Z");
  });

  it("returns nothing when no schedule is due", async () => {
    expect(await runGuildSchedules(config({ daysOfWeek: [2] }), now, context)).toBeUndefined();
    expect(startQuiz).not.toHaveBeenCalled();
  });

  it("creates a Discord event for the next start once", async () => {
    const schedules = await runGuildSchedules(
      config({ createDiscordEvent: true, questionCount: 1, lastRunUtc: "2026-11-30T19:31:00Z" }),
      now,
      context,
    );

    const [route, { body }] = vi.mocked(Config.rest.post).mock.calls[0] as [string, { body: Record<string, unknown> }];
    expect(route).toBe(Routes.guildScheduledEvents("g"));
    expect(body).toMatchObject({
      name: "Question of the day: Daily",
      entity_type: 3,
      entity_metadata: { location: "#trivia" },
      scheduled_start_time: "2026-12-07T19:30:00Z",
      scheduled_end_time: "2026-12-07T20:00:00Z",
    });
    expect(schedules![0]!.eventCreatedForUtc).toBe("2026-12-07T19:30:00Z");
  });

  it("holds the event in a voice or stage channel, where players answer in its chat", async () => {
    vi.mocked(Config.rest.get).mockResolvedValueOnce({ type: 2 }).mockResolvedValueOnce({ type: 13 });
    expect(await eventLocation("vc")).toEqual({ entity_type: 2, channel_id: "vc" });
    expect(await eventLocation("stage")).toEqual({ entity_type: 1, channel_id: "stage" });
  });

  it("keeps going when the quiz or event cannot be created", async () => {
    startQuiz.mockRejectedValueOnce(new Error("no bank"));
    vi.mocked(Config.rest.post).mockRejectedValueOnce(new Error("Missing Permissions"));

    const schedules = await runGuildSchedules(config({ createDiscordEvent: true }), now, context);

    expect(schedules![0]!.lastRunUtc).toBeDefined();
    expect(schedules![0]!.eventCreatedForUtc).toBeDefined();
  });

  it("saves the schedules on the latest config", async () => {
    vi.mocked(Config.guildQuizConfigStorage.listGuildConfigs).mockResolvedValue([config(), { guildId: "quiet", scope: "default" }]);
    vi.mocked(Config.guildQuizConfigStorage.getConfig).mockResolvedValue({ ...config(), lastWinnerUserIds: ["w"] });
    const clock = vi.spyOn(Temporal.Now, "instant").mockReturnValue(now);

    await quizSchedulerTimer({} as never, context);

    clock.mockRestore();
    expect(Config.guildQuizConfigStorage.upsertConfig).toHaveBeenCalledTimes(1);
    expect(Config.guildQuizConfigStorage.upsertConfig).toHaveBeenCalledWith(
      expect.objectContaining({ lastWinnerUserIds: ["w"], schedules: [expect.objectContaining({ lastRunUtc: expect.any(String) })] }),
    );
  });
});
