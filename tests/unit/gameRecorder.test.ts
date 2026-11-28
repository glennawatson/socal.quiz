import { beforeEach, describe, expect, it, vi } from "vitest";
import { Temporal } from "temporal-polyfill";
import { Routes } from "discord-api-types/v10";

vi.mock("../../src/util/config.ts", () => ({
  Config: {
    rest: { post: vi.fn(), put: vi.fn(), delete: vi.fn() },
    playerStatsStorage: undefined,
    gameHistoryStorage: { add: vi.fn() },
    guildQuizConfigStorage: { getConfig: vi.fn(), upsertConfig: vi.fn() },
  },
}));

import { addGameToStats, gameIdFor, gameStatsChange, passWinnerRole, recordGame } from "../../src/handlers/gameRecorder.ts";
import { type MemoryStats, memoryStats } from "../helpers/memoryStats.ts";
import { newAchievements } from "../../src/handlers/achievements.ts";
import { Config } from "../../src/util/config.ts";
import { emptyStats, periodsFor, type PlayerStats } from "../../src/util/playerStatsStorage.ts";
import { makeQuizState } from "../helpers/quizStateFactory.ts";

const finished = () =>
  makeQuizState({
    startedAt: "2026-11-28T12:00:00.000Z",
    players: ["u1", "u2", "u3"],
    totalScores: { u1: 500, u2: 300 },
    correctCounts: { u1: 5, u2: 3 },
    answeredCounts: { u1: 5, u2: 5, u3: 2 },
    bestStreaks: { u1: 5, u2: 2 },
    perfectRounds: { u1: 1 },
    fastestCorrectMs: { u1: 1500, u2: 4000 },
    questionStats: [{ questionId: "q1", question: "?", roundIndex: 0, answered: 3, correct: 2 }],
  });

describe("periodsFor", () => {
  it("names the month and ISO week", () => {
    expect(periodsFor(Temporal.Instant.from("2026-11-28T12:00:00Z"))).toEqual({ month: "m:2026-11", week: "w:2026-W48" });
    // 1 January 2027 is a Friday, so it belongs to the last ISO week of 2026.
    expect(periodsFor(Temporal.Instant.from("2027-01-01T00:00:00Z")).week).toBe("w:2026-W53");
    // 29 December 2025 is a Monday whose week belongs to 2026.
    expect(periodsFor(Temporal.Instant.from("2025-12-29T09:00:00Z")).week).toBe("w:2026-W01");
  });
});

describe("addGameToStats", () => {
  it("works out what the game adds, placing only the top three", () => {
    expect(gameStatsChange(finished(), "u1", 1)).toEqual({
      points: 500,
      games: 1,
      wins: 1,
      podiums: 1,
      correct: 5,
      answered: 5,
      perfectRounds: 1,
    });
    expect(gameStatsChange(finished(), "u3", 4)).toEqual({
      points: 0,
      games: 1,
      wins: 0,
      podiums: 0,
      correct: 0,
      answered: 2,
      perfectRounds: 0,
    });
  });

  it("adds the game to a player's totals", () => {
    const stats = addGameToStats(
      { ...emptyStats("u1", "all"), points: 50, games: 1, bestStreak: 7 },
      finished(),
      "u1",
      gameStatsChange(finished(), "u1", 1),
    );
    expect(stats).toEqual({
      userId: "u1",
      period: "all",
      points: 550,
      games: 2,
      wins: 1,
      podiums: 1,
      correct: 5,
      answered: 5,
      bestStreak: 7,
      perfectRounds: 1,
      achievements: [],
    });
  });
});

describe("achievements", () => {
  it("awards what was earned and not before", () => {
    const stats: PlayerStats = { ...emptyStats("u", "all"), wins: 1, games: 1, achievements: ["podium"] };
    const earned = newAchievements(stats, { rank: 1, bestStreak: 5, perfectRounds: 1, fastestCorrectMs: 1500 });
    expect(earned.map((a) => a.id)).toEqual(["first-win", "on-fire", "perfect-round", "speed-demon"]);
  });
});

describe("recordGame", () => {
  let stats: MemoryStats;

  beforeEach(() => {
    vi.clearAllMocks();
    stats = memoryStats();
    (Config as { playerStatsStorage: unknown }).playerStatsStorage = stats.storage;
    vi.mocked(Config.guildQuizConfigStorage.getConfig).mockResolvedValue(undefined);
  });

  it("saves all-time, monthly and weekly stats for every player", async () => {
    await recordGame(finished());

    const saved = [...stats.rows.values()].map((row) => `${row.period}|${row.userId}|${row.points}`);
    expect(saved).toEqual([
      "all|u1|500",
      "m:2026-11|u1|500",
      "w:2026-W48|u1|500",
      "all|u2|300",
      "m:2026-11|u2|300",
      "w:2026-W48|u2|300",
      "all|u3|0",
      "m:2026-11|u3|0",
      "w:2026-W48|u3|0",
    ]);
  });

  it("stores achievements on the all-time row and announces them", async () => {
    await recordGame(finished());

    expect(stats.rows.get("all|u1")!.achievements).toEqual(["first-win", "podium", "on-fire", "perfect-round", "speed-demon"]);
    expect(stats.rows.get("m:2026-11|u1")!.achievements).toEqual([]);

    const [route, { body }] = vi.mocked(Config.rest.post).mock.calls[0] as [string, { body: { allowed_mentions: { users: string[] } } }];
    expect(route).toBe(Routes.channelMessages("channel123"));
    expect(JSON.stringify(body)).toContain("First victory");
    expect(body.allowed_mentions.users).toEqual(["u1", "u2"]);
  });

  it("adds the game to the history with its winners, under an ID and end time that do not change", async () => {
    await recordGame({ ...finished(), endedAt: "2026-11-28T12:30:00Z" });

    expect(Config.gameHistoryStorage.add).toHaveBeenCalledWith(
      expect.objectContaining({
        gameId: `channel123-${Temporal.Instant.from("2026-11-28T12:00:00Z").epochMilliseconds}`,
        guildId: "guild123",
        bankName: "bank1",
        endedAt: "2026-11-28T12:30:00Z",
        playerCount: 3,
        winners: ["u1"],
        scores: { u1: 500, u2: 300 },
        questionStats: [{ questionId: "q1", question: "?", roundIndex: 0, answered: 3, correct: 2 }],
      }),
    );
    expect(gameIdFor(finished())).toBe(gameIdFor(finished()));
  });

  it("uses the current time for a game that ended before the end time was kept", async () => {
    await recordGame(finished());
    const record = vi.mocked(Config.gameHistoryStorage.add).mock.calls[0]![0];
    expect(Temporal.Instant.from(record.endedAt).epochMilliseconds).toBeGreaterThan(0);
  });

  it("counts a game once when the step runs again, and announces nothing the second time", async () => {
    await recordGame(finished());
    vi.mocked(Config.rest.post).mockClear();

    await recordGame(finished());

    expect(stats.rows.get("all|u1")).toMatchObject({ points: 500, games: 1 });
    expect(Config.rest.post).not.toHaveBeenCalled();
  });

  it("keeps what the game added to each player, so it can be voided", async () => {
    await recordGame(finished());
    const record = vi.mocked(Config.gameHistoryStorage.add).mock.calls[0]![0];
    expect(Object.keys(record.statsChanges!)).toEqual(["u1", "u2", "u3"]);
    expect(record.statsChanges!["u2"]).toMatchObject({ points: 300, wins: 0, podiums: 1 });
  });

  it("crowns the last one standing in a knockout game, even with fewer points", async () => {
    await recordGame({ ...finished(), format: "lastStanding", eliminated: ["u1", "u3"] });
    const record = vi.mocked(Config.gameHistoryStorage.add).mock.calls[0]![0];
    expect(record.winners).toEqual(["u2"]);
    expect(stats.rows.get("all|u2")).toMatchObject({ wins: 1 });
    expect(stats.rows.get("all|u1")).toMatchObject({ wins: 0, podiums: 1 });
  });

  it("still saves the game and passes the role on when the announcement fails", async () => {
    vi.mocked(Config.rest.post).mockRejectedValueOnce(new Error("Missing Access"));
    vi.mocked(Config.guildQuizConfigStorage.getConfig).mockResolvedValue({ guildId: "g", scope: "default", winnerRoleId: "r" });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    await recordGame(finished());

    expect(error).toHaveBeenCalledWith(expect.stringContaining("Could not announce achievements"));
    expect(Config.rest.put).toHaveBeenCalled();
    error.mockRestore();
  });

  it("posts nothing when nobody earned an achievement", async () => {
    for (const period of ["all", "m:2026-11", "w:2026-W48"]) {
      stats.rows.set(`${period}|u1`, {
        ...emptyStats("u1", period),
        achievements: ["first-win", "podium", "on-fire", "perfect-round", "speed-demon"],
      });
    }
    await recordGame(makeQuizState({ startedAt: "2026-11-28T12:00:00.000Z", players: ["u1"], totalScores: { u1: 0 } }));
    expect(Config.rest.post).not.toHaveBeenCalled();
  });
});

describe("passWinnerRole", () => {
  beforeEach(() => vi.clearAllMocks());

  it("takes the role from the last winners and gives it to the new ones", async () => {
    vi.mocked(Config.guildQuizConfigStorage.getConfig).mockResolvedValue({
      guildId: "g",
      scope: "default",
      winnerRoleId: "champ",
      lastWinnerUserIds: ["old", "both"],
    });

    await passWinnerRole("g", ["both", "new"]);

    expect(Config.rest.delete).toHaveBeenCalledWith(Routes.guildMemberRole("g", "old", "champ"), expect.anything());
    expect(vi.mocked(Config.rest.put).mock.calls.map(([route]) => route)).toEqual([
      Routes.guildMemberRole("g", "both", "champ"),
      Routes.guildMemberRole("g", "new", "champ"),
    ]);
    expect(Config.guildQuizConfigStorage.upsertConfig).toHaveBeenCalledWith(expect.objectContaining({ lastWinnerUserIds: ["both", "new"] }));
  });

  it("does nothing without a winner role or winners", async () => {
    vi.mocked(Config.guildQuizConfigStorage.getConfig).mockResolvedValue({ guildId: "g", scope: "default" });
    await passWinnerRole("g", ["u"]);
    vi.mocked(Config.guildQuizConfigStorage.getConfig).mockResolvedValue({ guildId: "g", scope: "default", winnerRoleId: "r" });
    await passWinnerRole("g", []);
    expect(Config.rest.put).not.toHaveBeenCalled();
  });

  it("logs and carries on when the bot cannot manage the role", async () => {
    vi.mocked(Config.guildQuizConfigStorage.getConfig).mockResolvedValue({ guildId: "g", scope: "default", winnerRoleId: "r" });
    vi.mocked(Config.rest.put).mockRejectedValue(new Error("Missing Permissions"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    await passWinnerRole("g", ["u"]);

    expect(error).toHaveBeenCalledWith(expect.stringContaining("Missing Permissions"));
    expect(Config.guildQuizConfigStorage.upsertConfig).not.toHaveBeenCalled();
  });
});
