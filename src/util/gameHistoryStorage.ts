import { odata, TableClient, type TableEntity } from "@azure/data-tables";
import { Temporal } from "temporal-polyfill";
import { fromJsonProperties, toJsonProperties } from "./tableJson.ts";
import { throwError } from "./errorHelpers.ts";
import type { GameRecord, PlayerStatsChange, QuestionStatView } from "../../shared/history.interfaces.ts";

/**
 * Works out a game's row key. Row keys sort ascending, so an inverted timestamp lists the newest game first.
 *
 * @param record - The game.
 * @returns The row key.
 */
function rowKeyFor(record: GameRecord): string {
  const endedMs = Temporal.Instant.from(record.endedAt).epochMilliseconds;
  return `${String(9_999_999_999_999 - endedMs).padStart(13, "0")}-${record.gameId}`;
}

interface GameColumns {
  gameId: string;
  bankName: string;
  channelId: string;
  startedAt: string;
  endedAt: string;
  playerCount: number;
  [jsonColumn: string]: unknown;
}

/** Stores finished games per guild in Azure Table Storage, newest first, for the history page. */
export class GameHistoryStorage {
  private readonly client: TableClient;

  /**
   * @param connectionString - The Azure Storage connection string.
   * @param tableClient - An optional pre-constructed TableClient instance.
   */
  constructor(connectionString?: string, tableClient?: TableClient) {
    const connection = connectionString ?? process.env.AZURE_STORAGE_CONNECTION_STRING;
    this.client =
      tableClient ??
      (connection ? TableClient.fromConnectionString(connection, "QuizGames") : throwError("Invalid connection string"));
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
   * Saves a finished game.
   *
   * @param record - The game.
   * @returns A promise that resolves when it is saved.
   */
  public async add(record: GameRecord): Promise<void> {
    await this.client.upsertEntity(
      {
        partitionKey: record.guildId,
        rowKey: rowKeyFor(record),
        gameId: record.gameId,
        bankName: record.bankName,
        channelId: record.channelId,
        startedAt: record.startedAt,
        endedAt: record.endedAt,
        playerCount: record.playerCount,
        ...toJsonProperties("winners", record.winners),
        ...toJsonProperties("scores", record.scores),
        ...toJsonProperties("questionStats", record.questionStats),
        ...toJsonProperties("statsChanges", record.statsChanges),
      },
      "Replace",
    );
  }

  /**
   * Deletes a game from the history.
   *
   * @param record - The game.
   * @returns A promise that resolves when it is deleted.
   */
  public async remove(record: GameRecord): Promise<void> {
    await this.client.deleteEntity(record.guildId, rowKeyFor(record));
  }

  /**
   * Lists a guild's most recent games.
   *
   * @param guildId - The guild.
   * @param limit - How many to return.
   * @returns The games, newest first.
   */
  public async list(guildId: string, limit = 20): Promise<GameRecord[]> {
    const games: GameRecord[] = [];
    const entities = this.client.listEntities<TableEntity<GameColumns>>({
      queryOptions: { filter: odata`PartitionKey eq ${guildId}` },
    });
    for await (const entity of entities) {
      games.push({
        gameId: entity.gameId,
        guildId,
        bankName: entity.bankName,
        channelId: entity.channelId,
        startedAt: entity.startedAt,
        endedAt: entity.endedAt,
        playerCount: entity.playerCount,
        winners: fromJsonProperties<string[]>(entity, "winners") ?? [],
        scores: fromJsonProperties<Record<string, number>>(entity, "scores") ?? {},
        questionStats: fromJsonProperties<QuestionStatView[]>(entity, "questionStats") ?? [],
        statsChanges: fromJsonProperties<Record<string, PlayerStatsChange>>(entity, "statsChanges"),
      });
      if (games.length >= limit) break;
    }
    return games;
  }
}
