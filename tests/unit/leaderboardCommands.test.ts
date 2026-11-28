import { describe, expect, it, vi } from "vitest";
import { Temporal } from "temporal-polyfill";
import { ApplicationCommandOptionType, MessageFlags } from "discord-api-types/v10";
import {
  formatLeaderboardRows,
  formatStatsCard,
  LeaderboardCommand,
  periodKey,
  StatsCommand,
} from "../../src/handlers/actions/leaderboardCommands.ts";
import { emptyStats, type PlayerStatsStorage } from "../../src/util/playerStatsStorage.ts";
import { generateErrorResponse, generateOptionMissingErrorResponse } from "../../src/util/interactionHelpers.ts";

const now = Temporal.Instant.from("2026-11-28T12:00:00Z");

describe("leaderboards", () => {
  it("maps a period choice to its stats key", () => {
    expect(periodKey(undefined, now)).toBe("all");
    expect(periodKey("month", now)).toBe("m:2026-11");
    expect(periodKey("week", now)).toBe("w:2026-W48");
  });

  it("formats rows with medals and accuracy", () => {
    const rows = [
      { ...emptyStats("a", "all"), points: 900, wins: 3, correct: 9, answered: 10 },
      { ...emptyStats("b", "all"), points: 500 },
      { ...emptyStats("c", "all"), points: 100 },
      { ...emptyStats("d", "all"), points: 50 },
    ];
    expect(formatLeaderboardRows(rows).split("\n")).toEqual([
      "🥇 <@a> — **900** pts · 3 wins · 90% right",
      "🥈 <@b> — **500** pts · 0 wins · 0% right",
      "🥉 <@c> — **100** pts · 0 wins · 0% right",
      "**4.** <@d> — **50** pts · 0 wins · 0% right",
    ]);
    expect(formatLeaderboardRows([])).toContain("Nobody has played yet");
  });

  it("posts the monthly leaderboard publicly without pinging", async () => {
    const stats = { leaderboard: vi.fn().mockResolvedValue([]) } as unknown as PlayerStatsStorage;
    const response = await new LeaderboardCommand(stats).execute({
      guild_id: "g",
      data: { options: [{ name: "period", type: ApplicationCommandOptionType.String, value: "month" }] },
    } as never);

    expect(vi.mocked(stats.leaderboard).mock.calls[0]![1]).toMatch(/^m:\d{4}-\d{2}$/);
    const data = (response as { data: { flags: number; allowed_mentions: unknown } }).data;
    expect(data.flags).toBe(MessageFlags.IsComponentsV2);
    expect(data.allowed_mentions).toEqual({ parse: [] });
    expect(JSON.stringify(data)).toContain("Leaderboard · This month");
  });

  it("shows a player's stats and achievements privately", async () => {
    const stats = {
      get: vi.fn().mockResolvedValue({ ...emptyStats("p", "all"), games: 4, wins: 1, achievements: ["first-win"] }),
    } as unknown as PlayerStatsStorage;
    const response = await new StatsCommand(stats).execute({
      guild_id: "g",
      member: { user: { id: "me" } },
      data: { options: [{ name: "player", type: ApplicationCommandOptionType.User, value: "p" }] },
    } as never);

    expect(stats.get).toHaveBeenCalledWith("g", "all", "p");
    const data = (response as { data: { flags: number } }).data;
    expect(data.flags).toBe(MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral);
    expect(JSON.stringify(data)).toContain("First victory");
  });

  it("titles the weekly and all-time leaderboards, and needs a guild", async () => {
    const stats = { leaderboard: vi.fn().mockResolvedValue([]) } as unknown as PlayerStatsStorage;
    const command = new LeaderboardCommand(stats);
    const week = await command.execute({
      guild_id: "g",
      data: { options: [{ name: "period", type: ApplicationCommandOptionType.String, value: "week" }] },
    } as never);
    expect(JSON.stringify(week)).toContain("Leaderboard · This week");
    expect(JSON.stringify(await command.execute({ guild_id: "g", data: {} } as never))).toContain("Leaderboard · All time");
    expect(await command.execute({ data: {} } as never)).toEqual(generateOptionMissingErrorResponse("guild id"));
  });

  it("reports storage errors for both commands", async () => {
    const stats = {
      leaderboard: vi.fn().mockRejectedValue(new Error("down")),
      get: vi.fn().mockRejectedValue(new Error("down")),
    } as unknown as PlayerStatsStorage;
    expect(await new LeaderboardCommand(stats).execute({ guild_id: "g", data: {} } as never)).toEqual(
      generateErrorResponse(new Error("down")),
    );
    expect(await new StatsCommand(stats).execute({ guild_id: "g", member: { user: { id: "me" } }, data: {} } as never)).toEqual(
      generateErrorResponse(new Error("down")),
    );
  });

  it("shows your own stats by default, with your accuracy, and needs a guild and a player", async () => {
    const stats = {
      get: vi.fn().mockResolvedValue({ ...emptyStats("me", "all"), correct: 3, answered: 4 }),
    } as unknown as PlayerStatsStorage;
    const command = new StatsCommand(stats);
    const response = await command.execute({ guild_id: "g", member: { user: { id: "me" } }, data: {} } as never);
    expect(stats.get).toHaveBeenCalledWith("g", "all", "me");
    expect(JSON.stringify(response)).toContain("3 of 4 right (75%)");

    expect(await command.execute({ member: { user: { id: "me" } }, data: {} } as never)).toEqual(
      generateOptionMissingErrorResponse("guild id"),
    );
    expect(await command.execute({ guild_id: "g", data: {} } as never)).toEqual(generateOptionMissingErrorResponse("guild id"));
  });

  it("encourages a player with no achievements", () => {
    const card = formatStatsCard("u", emptyStats("u", "all"));
    expect(card[0]).toBe("## 📊 Quiz stats for <@u>");
    expect(card[2]).toContain("No achievements yet");
  });
});
