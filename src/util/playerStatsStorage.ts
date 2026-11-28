import { odata, RestError, TableClient, type TableEntity } from "@azure/data-tables";
import { fromJsonProperties, toJsonProperties } from "./tableJson.ts";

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
 * Works out the monthly and weekly period keys for a moment.
 *
 * @param at - The moment.
 * @returns The month key ("m:YYYY-MM") and ISO week key ("w:YYYY-Www"), both in UTC.
 */
export function periodsFor(at: Date): { month: StatsPeriod; week: StatsPeriod } {
  const pad = (value: number): string => String(value).padStart(2, "0");
  const month = `m:${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}`;
  // An ISO week belongs to the year of its Thursday, so early January can fall in the previous year's last week.
  const thursday = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
  thursday.setUTCDate(thursday.getUTCDate() + 3 - ((thursday.getUTCDay() + 6) % 7));
  const week = Math.ceil(((thursday.getTime() - Date.UTC(thursday.getUTCFullYear(), 0, 1)) / 86_400_000 + 1) / 7);
  return { month, week: `w:${thursday.getUTCFullYear()}-W${pad(week)}` };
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
    if (!tableClient && !connection) throw new Error("Invalid connection string");
    this.client = tableClient ?? TableClient.fromConnectionString(connection ?? "", "QuizPlayerStats");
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
   * Lists a period's leaderboard.
   *
   * @param guildId - The guild.
   * @param period - The period.
   * @param limit - How many players to return.
   * @returns The players with the most points, highest first.
   */
  public async leaderboard(guildId: string, period: StatsPeriod, limit = 10): Promise<PlayerStats[]> {
    const rows: PlayerStats[] = [];
    const entities = this.client.listEntities<TableEntity<PlayerStatsColumns>>({
      queryOptions: { filter: odata`PartitionKey eq ${guildId} and period eq ${period}` },
    });
    for await (const entity of entities) {
      rows.push(fromEntity(entity));
    }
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
