import { odata, RestError, TableClient, type TableEntity } from "@azure/data-tables";
import { Temporal } from "temporal-polyfill";
import { fromJsonProperties, toJsonProperties } from "./tableJson.ts";
import { throwError } from "./errorHelpers.ts";
import type { PlayerStatsChange } from "../../shared/history.interfaces.ts";

/** A leaderboard period: all time, a calendar month ("m:2026-11") or an ISO week ("w:2026-W48"). */
export type StatsPeriod = string;

/** The all-time period. */
export const AllTime: StatsPeriod = "all";

/** One player's totals for one period. */
export interface PlayerStats {
  userId: string;
  period: StatsPeriod;
  points: number;
  games: number;
  wins: number;
  podiums: number;
  correct: number;
  answered: number;
  bestStreak: number;
  perfectRounds: number;
  /** Achievement IDs earned, kept on the all-time row. */
  achievements: string[];
}

/**
 * Creates empty totals for a player.
 *
 * @param userId - The player.
 * @param period - The period.
 * @returns Zeroed stats.
 */
export function emptyStats(userId: string, period: StatsPeriod): PlayerStats {
  return {
    userId,
    period,
    points: 0,
    games: 0,
    wins: 0,
    podiums: 0,
    correct: 0,
    answered: 0,
    bestStreak: 0,
    perfectRounds: 0,
    achievements: [],
  };
}

/**
 * Adds a change to a player's totals, or takes it away. Counts never go below zero; points can, since lost wagers
 * and quizmaster fixes can take points away.
 *
 * @param stats - The totals.
 * @param change - What to add.
 * @param direction - 1 to add the change, -1 to take it away.
 * @returns The new totals.
 */
export function applyStatsChange(stats: PlayerStats, change: PlayerStatsChange, direction: 1 | -1): PlayerStats {
  const count = (before: number, delta: number): number => Math.max(0, before + direction * delta);
  return {
    ...stats,
    points: stats.points + direction * change.points,
    games: count(stats.games, change.games),
    wins: count(stats.wins, change.wins),
    podiums: count(stats.podiums, change.podiums),
    correct: count(stats.correct, change.correct),
    answered: count(stats.answered, change.answered),
    perfectRounds: count(stats.perfectRounds, change.perfectRounds),
  };
}

/**
 * Works out the monthly and weekly period keys for a moment.
 *
 * @param at - The moment.
 * @returns The month key ("m:YYYY-MM") and ISO week key ("w:YYYY-Www"), both in UTC.
 */
export function periodsFor(at: Temporal.Instant): { month: StatsPeriod; week: StatsPeriod } {
  const day = at.toZonedDateTimeISO("UTC").toPlainDate();
  // weekOfYear is only undefined for calendars without weeks; this date is always ISO.
  const pad = (value: number | undefined): string => String(value).padStart(2, "0");
  // An ISO week belongs to the year of its Thursday, so early January can fall in the previous year's last week.
  return { month: `m:${day.year}-${pad(day.month)}`, week: `w:${day.yearOfWeek}-W${pad(day.weekOfYear)}` };
}

interface PlayerStatsColumns {
  userId: string;
  period: string;
  points: number;
  games: number;
  wins: number;
  podiums: number;
  correct: number;
  answered: number;
  bestStreak: number;
  perfectRounds: number;
  [jsonColumn: string]: unknown;
}

/** Stores players' totals per guild and period in Azure Table Storage, for leaderboards and /stats. */
export class PlayerStatsStorage {
  private readonly client: TableClient;

  /**
   * @param connectionString - The Azure Storage connection string.
   * @param tableClient - An optional pre-constructed TableClient instance.
   */
  constructor(connectionString?: string, tableClient?: TableClient) {
    const connection = connectionString ?? process.env.AZURE_STORAGE_CONNECTION_STRING;
    this.client =
      tableClient ??
      (connection ? TableClient.fromConnectionString(connection, "QuizPlayerStats") : throwError("Invalid connection string"));
  }

  /**
   * Creates the table if it does not exist.
   *
   * @returns A promise that resolves when the table exists.
   */
  public async initialize(): Promise<void> {
    await this.client.createTable();
  }

  /**
   * Reads a player's totals for a period.
   *
   * @param guildId - The guild.
   * @param period - The period.
   * @param userId - The player.
   * @returns The totals, or zeroes if the player has none.
   */
  public async get(guildId: string, period: StatsPeriod, userId: string): Promise<PlayerStats> {
    try {
      const entity = await this.client.getEntity<TableEntity<PlayerStatsColumns>>(guildId, `${period}|${userId}`);
      return fromEntity(entity);
    } catch (error) {
      if (error instanceof RestError && error.statusCode === 404) return emptyStats(userId, period);
      throw error;
    }
  }

  /**
   * Saves a player's totals.
   *
   * @param guildId - The guild.
   * @param stats - The totals.
   * @returns A promise that resolves when they are saved.
   */
  public async save(guildId: string, stats: PlayerStats): Promise<void> {
    const { achievements, ...columns } = stats;
    await this.client.upsertEntity(
      {
        partitionKey: guildId,
        rowKey: `${stats.period}|${stats.userId}`,
        ...columns,
        ...toJsonProperties("achievements", achievements),
      },
      "Replace",
    );
  }

  /**
   * Lists every period's totals for one player.
   *
   * @param guildId - The guild.
   * @param userId - The player.
   * @returns The player's totals, one per period they have played in.
   */
  public async listPlayer(guildId: string, userId: string): Promise<PlayerStats[]> {
    const entities = this.client.listEntities<TableEntity<PlayerStatsColumns>>({
      queryOptions: { filter: odata`PartitionKey eq ${guildId} and userId eq ${userId}` },
    });
    return await Array.fromAsync(entities, fromEntity);
  }

  /**
   * Deletes a player's totals for one period.
   *
   * @param guildId - The guild.
   * @param stats - The totals to delete.
   * @returns A promise that resolves when they are deleted.
   */
  public async remove(guildId: string, stats: PlayerStats): Promise<void> {
    await this.client.deleteEntity(guildId, `${stats.period}|${stats.userId}`);
  }

  /**
   * Lists a period's leaderboard.
   *
   * @param guildId - The guild.
   * @param period - The period.
   * @param limit - How many players to return.
   * @returns The players with the most points, highest first.
   */
  public async leaderboard(guildId: string, period: StatsPeriod, limit = 10): Promise<PlayerStats[]> {
    const entities = this.client.listEntities<TableEntity<PlayerStatsColumns>>({
      queryOptions: { filter: odata`PartitionKey eq ${guildId} and period eq ${period}` },
    });
    const rows = await Array.fromAsync(entities, fromEntity);
    return rows.toSorted((a, b) => b.points - a.points || b.wins - a.wins).slice(0, limit);
  }
}

/**
 * Reads a stats row.
 *
 * @param entity - The table entity.
 * @returns The player's totals.
 */
function fromEntity(entity: TableEntity<PlayerStatsColumns>): PlayerStats {
  return {
    userId: entity.userId,
    period: entity.period,
    points: entity.points,
    games: entity.games,
    wins: entity.wins,
    podiums: entity.podiums,
    correct: entity.correct,
    answered: entity.answered,
    bestStreak: entity.bestStreak,
    perfectRounds: entity.perfectRounds,
    achievements: fromJsonProperties<string[]>(entity, "achievements") ?? [],
  };
}
