import { beforeEach, describe, expect, it, vi } from "vitest";
import { Temporal } from "temporal-polyfill";
import { adjustStats, changesFromScores, resetStats, voidGame } from "../../src/handlers/statsMaintenance.ts";
import { emptyStats, type PlayerStats, type PlayerStatsStorage } from "../../src/util/playerStatsStorage.ts";
import type { GameHistoryStorage } from "../../src/util/gameHistoryStorage.ts";
import type { GameRecord } from "../../shared/history.interfaces.ts";

const game = (overrides: Partial<GameRecord> = {}): GameRecord => ({
  gameId: "game1",
  guildId: "g",
  bankName: "Movies",
  channelId: "c",
  startedAt: "2026-11-28T19:30:00Z",
  endedAt: "2026-11-28T20:00:00Z",
  playerCount: 5,
  winners: ["a"],
  scores: { a: 300, b: 200, c: 100, d: 50, e: 0 },
  questionStats: [],
  ...overrides,
});

describe("stats maintenance", () => {
  let rows: Map<string, PlayerStats>;
  let stats: PlayerStatsStorage;
  let history: GameHistoryStorage;

  beforeEach(() => {
    rows = new Map();
    stats = {
      get: vi.fn(async (_guild: string, period: string, userId: string) => rows.get(`${period}|${userId}`) ?? emptyStats(userId, period)),
      save: vi.fn(async (_guild: string, row: PlayerStats) => {
        rows.set(`${row.period}|${row.userId}`, row);
      }),
      listPlayer: vi.fn(async (_guild: string, userId: string) => [...rows.values()].filter((row) => row.userId === userId)),
      remove: vi.fn(async (_guild: string, row: PlayerStats) => {
        rows.delete(`${row.period}|${row.userId}`);
      }),
    } as unknown as PlayerStatsStorage;
    history = { remove: vi.fn() } as unknown as GameHistoryStorage;
  });

  it("works out what an older game added from its scores", () => {
    const changes = changesFromScores(game());
    expect(changes["a"]).toEqual({ points: 300, games: 1, wins: 1, podiums: 1, correct: 0, answered: 0, perfectRounds: 0 });
    expect(changes["c"]).toMatchObject({ wins: 0, podiums: 1 });
    expect(changes["d"]).toMatchObject({ podiums: 0 });
    // A player who scored nothing did not place.
    expect(changes["e"]).toMatchObject({ points: 0, games: 1, podiums: 0 });
  });

  it("voids a game in its own month and week, using what it recorded, and removes it from the history", async () => {
    rows.set("all|a", { ...emptyStats("a", "all"), points: 1000, games: 4, wins: 2, correct: 9, answered: 12 });
    const recorded = game({
      statsChanges: { a: { points: 300, games: 1, wins: 1, podiums: 1, correct: 3, answered: 4, perfectRounds: 0 } },
    });

    expect(await voidGame(stats, history, recorded)).toBe(1);

    expect(rows.get("all|a")).toMatchObject({ points: 700, games: 3, wins: 1, correct: 6, answered: 8 });
    expect([...rows.keys()].toSorted()).toEqual(["all|a", "m:2026-11|a", "w:2026-W48|a"]);
    expect(history.remove).toHaveBeenCalledWith(recorded);
  });

  it("voids an older game from its scores", async () => {
    expect(await voidGame(stats, history, game())).toBe(5);
    expect(rows.get("all|b")).toMatchObject({ points: -200, games: 0 });
  });

  it("adjusts a player's totals for all time, this month and this week", async () => {
    const after = await adjustStats(stats, "g", "u", { points: 50, wins: 1, games: 0 }, Temporal.Instant.from("2026-12-02T10:00:00Z"));
    expect(after).toMatchObject({ period: "all", points: 50, wins: 1 });
    expect([...rows.keys()].toSorted()).toEqual(["all|u", "m:2026-12|u", "w:2026-W49|u"]);
  });

  it("adjusts using the current time by default", async () => {
    await adjustStats(stats, "g", "u", { points: 1, wins: 0, games: 0 });
    expect(rows.size).toBe(3);
  });

  it("clears every period's totals for a player", async () => {
    rows.set("all|u", emptyStats("u", "all"));
    rows.set("m:2026-11|u", emptyStats("u", "m:2026-11"));
    rows.set("all|other", emptyStats("other", "all"));

    expect(await resetStats(stats, "g", "u")).toBe(2);
    expect([...rows.keys()]).toEqual(["all|other"]);
  });
});
