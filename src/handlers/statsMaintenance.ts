import { Temporal } from "temporal-polyfill";
import type { GameRecord, PlayerStatsChange } from "../../shared/history.interfaces.ts";
import { AllTime, applyStatsChange, type PlayerStats, type PlayerStatsStorage, periodsFor } from "../util/playerStatsStorage.ts";
import type { GameHistoryStorage } from "../util/gameHistoryStorage.ts";
import { rankScores } from "./scoreboard.ts";

/** A change with nothing in it, to build partial changes from. */
const NoChange: PlayerStatsChange = { points: 0, games: 0, wins: 0, podiums: 0, correct: 0, answered: 0, perfectRounds: 0 };

/**
 * Works out what a game recorded before changes were kept added to each player: its points, one game, a win for
 * the winners and a podium for the top three who scored. Their right and answered counts cannot be recovered.
 *
 * @param game - The game.
 * @returns The change per player.
 */
export function changesFromScores(game: GameRecord): Record<string, PlayerStatsChange> {
  const placed = new Map(rankScores(game.scores).filter((entry) => entry.score > 0).map((entry) => [entry.userId, entry.rank]));
  return Object.fromEntries(
    Object.entries(game.scores).map(([userId, points]) => [
      userId,
      {
        ...NoChange,
        points,
        games: 1,
        wins: game.winners.includes(userId) ? 1 : 0,
        podiums: (placed.get(userId) ?? Number.MAX_SAFE_INTEGER) <= 3 ? 1 : 0,
      },
    ]),
  );
}

/**
 * Applies a change to a player's all-time totals and the totals of one month and week.
 *
 * @param stats - The player stats storage.
 * @param guildId - The guild.
 * @param userId - The player.
 * @param change - The change.
 * @param direction - 1 to add it, -1 to take it away.
 * @param at - A moment in the month and week to change.
 * @param changeId - Identifies the change, so it is applied to each row at most once.
 * @returns The player's new all-time totals.
 */
async function changePlayer(
  stats: PlayerStatsStorage,
  guildId: string,
  userId: string,
  change: PlayerStatsChange,
  direction: 1 | -1,
  at: Temporal.Instant,
  changeId?: string,
): Promise<PlayerStats> {
  const update = async (period: string): Promise<PlayerStats> =>
    (await stats.update(guildId, period, userId, (before) => applyStatsChange(before, change, direction), changeId)).stats;
  const { month, week } = periodsFor(at);
  const allTime = await update(AllTime);
  await update(month);
  await update(week);
  return allTime;
}

/**
 * Voids a finished game, so it can be played again: takes what it added off each player's all-time totals and the
 * totals for the game's month and week, and removes it from the history. Achievements earned are kept.
 *
 * @param stats - The player stats storage.
 * @param history - The game history storage.
 * @param game - The game.
 * @returns How many players' totals were changed.
 */
export async function voidGame(stats: PlayerStatsStorage, history: GameHistoryStorage, game: GameRecord): Promise<number> {
  const changes = Object.entries(game.statsChanges ?? changesFromScores(game));
  const startedAt = Temporal.Instant.from(game.startedAt);
  // Voiding twice at once, or a retry, must not take the game off anyone twice.
  for (const [userId, change] of changes) {
    await changePlayer(stats, game.guildId, userId, change, -1, startedAt, `void:${game.gameId}`);
  }
  await history.remove(game);
  return changes.length;
}

/**
 * Adds to (or takes from) a player's saved totals: all time, and this month and week.
 *
 * @param stats - The player stats storage.
 * @param guildId - The guild.
 * @param userId - The player.
 * @param change - Points, wins and games to add; negative numbers take them away.
 * @param now - The current time.
 * @returns The player's new all-time totals.
 */
export async function adjustStats(
  stats: PlayerStatsStorage,
  guildId: string,
  userId: string,
  change: Pick<PlayerStatsChange, "points" | "wins" | "games">,
  now: Temporal.Instant = Temporal.Now.instant(),
): Promise<PlayerStats> {
  return await changePlayer(stats, guildId, userId, { ...NoChange, ...change }, 1, now);
}

/**
 * Clears a player's saved totals in every period, achievements included.
 *
 * @param stats - The player stats storage.
 * @param guildId - The guild.
 * @param userId - The player.
 * @returns How many periods' totals were cleared.
 */
export async function resetStats(stats: PlayerStatsStorage, guildId: string, userId: string): Promise<number> {
  const rows = await stats.listPlayer(guildId, userId);
  await Promise.all(rows.map((row) => stats.remove(guildId, row)));
  return rows.length;
}
