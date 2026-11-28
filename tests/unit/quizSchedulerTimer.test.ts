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
    rest: { post: vi.fn(async () => ({ id: "event-1" })), patch: vi.fn(), get: vi.fn(async () => ({ type: 0, name: "trivia" })) },
    quizManagerFactory: { getQuizManager: vi.fn(async () => ({ startQuiz })) },
    guildQuizConfigStorage: { listGuildConfigs: vi.fn(), getConfig: vi.fn(), upsertConfig: vi.fn() },
  },
}));

import { eventLocations, quizSchedulerTimer, runGuildSchedules } from "../../src/functions/quizSchedulerTimer.ts";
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

  it("logs a start only when the quiz really started, and leaves a running game alone", async () => {
    const log = vi.mocked((context as { log: ReturnType<typeof vi.fn> }).log);
    const warn = vi.mocked((context as { warn: ReturnType<typeof vi.fn> }).warn);

    startQuiz.mockResolvedValueOnce({ type: 4, data: { content: "Quiz started with 1 round and 1 question in automatic mode." } });
    await runGuildSchedules(config(), now, context);
    expect(log).toHaveBeenCalledWith("Started scheduled quiz s in guild g");

    startQuiz.mockResolvedValueOnce({ type: 4, data: { content: "A quiz is already running in this channel. Stop it with /stop_quiz first." } });
    await runGuildSchedules(config(), now, context);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Scheduled quiz s did not start"));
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
    expect(schedules![0]!.discordEventId).toBe("event-1");
  });

  it("holds the event in a voice or stage channel, with an external fallback for a stage", async () => {
    vi.mocked(Config.rest.get).mockResolvedValueOnce({ type: 2, name: "Game night" }).mockResolvedValueOnce({ type: 13, name: "Main stage" });
    expect(await eventLocations("vc")).toEqual([{ entity_type: 2, channel_id: "vc" }]);
    expect(await eventLocations("stage")).toEqual([
      { entity_type: 1, channel_id: "stage" },
      { entity_type: 3, entity_metadata: { location: "#Main stage" } },
    ]);
  });

  it("falls back to an external event when the stage event is refused", async () => {
    vi.mocked(Config.rest.get).mockResolvedValueOnce({ type: 13, name: "Main stage" });
    vi.mocked(Config.rest.post).mockRejectedValueOnce(new Error("Missing Permissions")).mockResolvedValueOnce({ id: "event-2" });

    const schedules = await runGuildSchedules(
      config({ createDiscordEvent: true, lastRunUtc: "2026-11-30T19:31:00Z" }),
      now,
      context,
    );

    const bodies = vi.mocked(Config.rest.post).mock.calls.map(([, options]) => (options as { body: { entity_type: number } }).body);
    expect(bodies.map((b) => b.entity_type)).toEqual([1, 3]);
    expect(schedules![0]!.discordEventId).toBe("event-2");
  });

  it("starts the Discord event made for the start that is due", async () => {
    await runGuildSchedules(
      config({ discordEventId: "event-9", eventCreatedForUtc: "2026-11-30T19:30:00.000Z" }),
      now,
      context,
    );

    expect(Config.rest.patch).toHaveBeenCalledWith(Routes.guildScheduledEvent("g", "event-9"), { body: { status: 2 } });
    expect(startQuiz).toHaveBeenCalled();
  });

  it("names a channel without a name generically, and logs an event that cannot be started", async () => {
    vi.mocked(Config.rest.get).mockResolvedValueOnce({ type: 0 });
    expect(await eventLocations("c")).toEqual([{ entity_type: 3, entity_metadata: { location: "In the quiz channel" } }]);

    vi.mocked(Config.rest.patch).mockRejectedValueOnce(new Error("Unknown Guild Scheduled Event"));
    await runGuildSchedules(config({ discordEventId: "gone", eventCreatedForUtc: "2026-11-30T19:30:00Z" }), now, context);
    expect(vi.mocked((context as { log: ReturnType<typeof vi.fn> }).log).mock.calls[0]![0]).toContain("Could not start Discord event gone");
    expect(startQuiz).toHaveBeenCalled();
  });

  it("does nothing for a guild without schedules", async () => {
    expect(await runGuildSchedules({ guildId: "g", scope: "default" }, now, context)).toBeUndefined();
  });

  it("saves nothing when no schedule is due, and keeps the read config when the latest cannot be found", async () => {
    vi.mocked(Config.guildQuizConfigStorage.listGuildConfigs).mockResolvedValueOnce([config({ daysOfWeek: [2] })]);
    await quizSchedulerTimer({} as never, context);
    expect(Config.guildQuizConfigStorage.upsertConfig).not.toHaveBeenCalled();

    vi.mocked(Config.guildQuizConfigStorage.listGuildConfigs).mockResolvedValueOnce([config()]);
    vi.mocked(Config.guildQuizConfigStorage.getConfig).mockResolvedValueOnce(undefined);
    const clock = vi.spyOn(Temporal.Now, "instant").mockReturnValue(now);
    await quizSchedulerTimer({} as never, context);
    clock.mockRestore();
    expect(Config.guildQuizConfigStorage.upsertConfig).toHaveBeenCalledWith(expect.objectContaining({ guildId: "g", locale: "fr" }));
  });

  it("leaves an event for a different start alone", async () => {
    await runGuildSchedules(config({ discordEventId: "event-9", eventCreatedForUtc: "2026-12-07T19:30:00Z" }), now, context);
    expect(Config.rest.patch).not.toHaveBeenCalled();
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
