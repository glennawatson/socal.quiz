import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApplicationCommandOptionType } from "discord-api-types/v10";
import {
  AdjustPlayerCommand,
  AdjustStatsCommand,
  describeCorrection,
  gameLabel,
  ResetStatsCommand,
  VoidGameCommand,
} from "../../src/handlers/actions/maintenanceCommands.ts";
import { createEphemeralResponse, generateErrorResponse, generateOptionMissingErrorResponse } from "../../src/util/interactionHelpers.ts";
import { emptyStats, type PlayerStats, type PlayerStatsStorage } from "../../src/util/playerStatsStorage.ts";
import type { GameHistoryStorage } from "../../src/util/gameHistoryStorage.ts";
import type { GameRecord } from "../../shared/history.interfaces.ts";

const user = (value = "u1") => ({ name: "player", type: ApplicationCommandOptionType.User, value });
const text = (name: string, value: string) => ({ name, type: ApplicationCommandOptionType.String, value });
const integer = (name: string, value: number) => ({ name, type: ApplicationCommandOptionType.Integer, value });
const boolean = (name: string, value: boolean) => ({ name, type: ApplicationCommandOptionType.Boolean, value });

const slash = (options: unknown[], guildId: string | null = "g") =>
  ({ guild_id: guildId ?? undefined, channel: { id: "c" }, data: { name: "x", options } }) as never;

const game = (gameId: string, bankName = "Movies"): GameRecord => ({
  gameId,
  guildId: "g",
  bankName,
  channelId: "c",
  startedAt: "2026-11-28T19:30:00Z",
  endedAt: "2026-11-28T20:00:00Z",
  playerCount: 1,
  winners: ["u1"],
  scores: { u1: 100 },
  questionStats: [],
});

describe("describeCorrection", () => {
  it("says what changed for each kind of fix", () => {
    expect(describeCorrection({ userId: "u", kind: "add", points: 50 })).toBe("Added 50 points to <@u>'s game total.");
    expect(describeCorrection({ userId: "u", kind: "add", points: -20 })).toBe("Took 20 points off <@u>'s game total.");
    expect(describeCorrection({ userId: "u", kind: "set", points: 300 })).toBe("Set <@u>'s game total to 300 points.");
    expect(describeCorrection({ userId: "u", kind: "revive", points: 0 })).toBe("<@u> is back in the game with one life.");
    expect(describeCorrection({ userId: "u", kind: "remove", points: 0 })).toContain("<@u> is out of this game.");
  });

  it("names a game by its bank and when it ended, in UTC", () => {
    expect(gameLabel(game("x"))).toBe("Movies · 2026-11-28 20:00 UTC");
    expect(gameLabel(game("x", "b".repeat(200)))).toHaveLength(100);
  });
});

describe("AdjustPlayerCommand", () => {
  let manager: { correctPlayer: ReturnType<typeof vi.fn> };
  let command: AdjustPlayerCommand;

  beforeEach(() => {
    manager = { correctPlayer: vi.fn().mockResolvedValue(true) };
    command = new AdjustPlayerCommand({ getQuizManager: vi.fn().mockResolvedValue(manager) } as never);
  });

  it("offers each kind of fix, with points limited", () => {
    const json = command.data().toJSON();
    expect(json.name).toBe("adjust_player");
    expect(json.options?.map((o) => o.name)).toEqual(["player", "change", "points"]);
    expect(JSON.stringify(json)).toContain('"max_value":1000000');
  });

  it("sends the fix to the channel's game and confirms it", async () => {
    const response = await command.execute(slash([user(), text("change", "add"), integer("points", 25)]));
    expect(manager.correctPlayer).toHaveBeenCalledWith("g", "c", { userId: "u1", kind: "add", points: 25 });
    expect(response).toEqual(createEphemeralResponse("Added 25 points to <@u1>'s game total."));
  });

  it("needs no points to bring a player back or remove them", async () => {
    await command.execute(slash([user(), text("change", "revive")]));
    expect(manager.correctPlayer).toHaveBeenCalledWith("g", "c", { userId: "u1", kind: "revive", points: 0 });
  });

  it("asks for points to add or set", async () => {
    expect(await command.execute(slash([user(), text("change", "set")]))).toEqual(
      createEphemeralResponse("Say how many points with the points option."),
    );
    expect(manager.correctPlayer).not.toHaveBeenCalled();
  });

  it("needs a guild, a player and a known change", async () => {
    const missing = generateOptionMissingErrorResponse("player and change");
    expect(await command.execute(slash([user(), text("change", "add")], null))).toEqual(missing);
    expect(await command.execute(slash([text("change", "add")]))).toEqual(missing);
    expect(await command.execute(slash([user(), text("change", "explode")]))).toEqual(missing);
  });

  it("points to the saved-totals commands when no game is running, and reports errors", async () => {
    manager.correctPlayer.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error("down"));
    expect(JSON.stringify(await command.execute(slash([user(), text("change", "remove")])))).toContain("/adjust_stats");
    expect(await command.execute(slash([user(), text("change", "remove")]))).toEqual(generateErrorResponse(new Error("down")));
  });
});

describe("saved totals commands", () => {
  let rows: Map<string, PlayerStats>;
  let stats: PlayerStatsStorage;
  let history: { list: ReturnType<typeof vi.fn>; remove: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    rows = new Map();
    stats = {
      get: vi.fn(async (_g: string, period: string, userId: string) => rows.get(`${period}|${userId}`) ?? emptyStats(userId, period)),
      save: vi.fn(async (_g: string, row: PlayerStats) => {
        rows.set(`${row.period}|${row.userId}`, row);
      }),
      listPlayer: vi.fn(async (_g: string, userId: string) => [...rows.values()].filter((r) => r.userId === userId)),
      remove: vi.fn(async (_g: string, row: PlayerStats) => {
        rows.delete(`${row.period}|${row.userId}`);
      }),
    } as unknown as PlayerStatsStorage;
    history = { list: vi.fn().mockResolvedValue([game("g1"), game("g2", "Science")]), remove: vi.fn() };
  });

  describe("AdjustStatsCommand", () => {
    it("takes points, wins and games", () => {
      const json = new AdjustStatsCommand(stats).data().toJSON();
      expect(json.name).toBe("adjust_stats");
      expect(json.options?.map((o) => [o.name, o.required])).toEqual([
        ["player", true],
        ["points", true],
        ["wins", false],
        ["games", false],
      ]);
    });

    it("adds to the totals and shows the new all-time ones", async () => {
      rows.set("all|u1", { ...emptyStats("u1", "all"), points: 100, wins: 1, games: 2 });
      const response = await new AdjustStatsCommand(stats).execute(slash([user(), integer("points", -30), integer("wins", 1), integer("games", 1)]));
      expect(response).toEqual(
        createEphemeralResponse("Updated <@u1>'s leaderboard totals. All time they now have 70 points, 2 wins and 3 games."),
      );
    });

    it("changes only points when wins and games are left out", async () => {
      await new AdjustStatsCommand(stats).execute(slash([user(), integer("points", 5)]));
      expect(rows.get("all|u1")).toMatchObject({ points: 5, wins: 0, games: 0 });
    });

    it("needs a guild, a player and points, and reports errors", async () => {
      const command = new AdjustStatsCommand(stats);
      const missing = generateOptionMissingErrorResponse("player and points");
      expect(await command.execute(slash([user(), integer("points", 5)], null))).toEqual(missing);
      expect(await command.execute(slash([integer("points", 5)]))).toEqual(missing);
      expect(await command.execute(slash([user()]))).toEqual(missing);

      vi.mocked(stats.get).mockRejectedValueOnce(new Error("down"));
      expect(await command.execute(slash([user(), integer("points", 5)]))).toEqual(generateErrorResponse(new Error("down")));
    });
  });

  describe("ResetStatsCommand", () => {
    it("asks for a player and a confirmation", () => {
      const json = new ResetStatsCommand(stats).data().toJSON();
      expect(json.options?.map((o) => [o.name, o.required])).toEqual([
        ["player", true],
        ["confirm", true],
      ]);
    });

    it("clears the totals only when confirmed", async () => {
      rows.set("all|u1", emptyStats("u1", "all"));
      const command = new ResetStatsCommand(stats);

      expect(JSON.stringify(await command.execute(slash([user(), boolean("confirm", false)])))).toContain("Nothing was changed");
      expect(rows.size).toBe(1);

      expect(await command.execute(slash([user(), boolean("confirm", true)]))).toEqual(
        createEphemeralResponse("Cleared <@u1>'s totals in 1 leaderboard periods."),
      );
      expect(rows.size).toBe(0);
    });

    it("needs a guild and a player, and reports errors", async () => {
      const command = new ResetStatsCommand(stats);
      expect(await command.execute(slash([user(), boolean("confirm", true)], null))).toEqual(generateOptionMissingErrorResponse("player"));
      expect(await command.execute(slash([boolean("confirm", true)]))).toEqual(generateOptionMissingErrorResponse("player"));
      vi.mocked(stats.listPlayer).mockRejectedValueOnce(new Error("down"));
      expect(await command.execute(slash([user(), boolean("confirm", true)]))).toEqual(generateErrorResponse(new Error("down")));
    });
  });

  describe("VoidGameCommand", () => {
    const autocomplete = (options: unknown[], inGuild = true) =>
      ({ guild_id: inGuild ? "g" : undefined, data: { name: "void_game", options } }) as never;

    it("offers recent games, matching what was typed", async () => {
      const command = new VoidGameCommand(stats, history as unknown as GameHistoryStorage);
      expect(command.data().toJSON().options).toEqual([expect.objectContaining({ name: "game", autocomplete: true, required: true })]);

      const all = await command.handleAutocomplete(autocomplete([{ name: "game", type: 3, value: "", focused: true }]));
      expect(all.choices).toEqual([
        { name: "Movies · 2026-11-28 20:00 UTC", value: "g1" },
        { name: "Science · 2026-11-28 20:00 UTC", value: "g2" },
      ]);
      const matched = await command.handleAutocomplete(autocomplete([{ name: "game", type: 3, value: "sci", focused: true }]));
      expect(matched.choices?.map((c) => c.value)).toEqual(["g2"]);
      expect(history.list).toHaveBeenCalledWith("g", 100);
    });

    it("offers nothing without a guild or a focused option", async () => {
      const command = new VoidGameCommand(stats, history as unknown as GameHistoryStorage);
      expect(await command.handleAutocomplete(autocomplete([{ name: "game", type: 3, value: "", focused: true }], false))).toEqual({ choices: [] });
      expect(await command.handleAutocomplete(autocomplete([]))).toEqual({ choices: [] });
      expect(await command.handleAutocomplete(autocomplete([{ name: "group", type: 2, focused: true, options: [] }]))).toEqual({ choices: [] });
    });

    it("voids the chosen game", async () => {
      rows.set("all|u1", { ...emptyStats("u1", "all"), points: 100, games: 1, wins: 1 });
      const command = new VoidGameCommand(stats, history as unknown as GameHistoryStorage);

      const response = await command.execute(slash([text("game", "g1")]));

      expect(JSON.stringify(response)).toContain("Voided Movies · 2026-11-28 20:00 UTC: took it off 1 players' totals");
      expect(rows.get("all|u1")).toMatchObject({ points: 0, games: 0, wins: 0 });
      expect(history.remove).toHaveBeenCalledWith(game("g1"));
    });

    it("says when the game is gone, needs a guild and a game, and reports errors", async () => {
      const command = new VoidGameCommand(stats, history as unknown as GameHistoryStorage);
      expect(JSON.stringify(await command.execute(slash([text("game", "nope")])))).toContain("not in the recent history");
      expect(await command.execute(slash([text("game", "g1")], null))).toEqual(generateOptionMissingErrorResponse("game"));
      expect(await command.execute(slash([]))).toEqual(generateOptionMissingErrorResponse("game"));
      history.list.mockRejectedValueOnce(new Error("down"));
      expect(await command.execute(slash([text("game", "g1")]))).toEqual(generateErrorResponse(new Error("down")));
    });
  });
});
