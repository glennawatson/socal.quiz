import { odata, RestError, TableClient, type TableEntity } from "@azure/data-tables";
import { defaultQuizConfig } from "../quizConfig.interfaces.js";
import type {
  GuildQuizConfig,
  InterQuestionMessage,
  QuizAdvanceMode,
  QuizRoundConfig,
  QuizSchedule,
  ResolvedQuizConfig,
  ScoringRules,
} from "../quizConfig.interfaces.js";
import type { QuizFormat } from "../../shared/quizConfig.interfaces.js";
import { fromJsonProperties, toJsonProperties } from "./tableJson.js";

/** The guild-wide config scope. */
export const DefaultConfigScope = "default";

/** The primitive columns of a config row; lists are stored with {@link toJsonProperties}. */
interface GuildQuizConfigColumns {
  guildId: string;
  scope: string;
  defaultQuestionShowTimeMs?: number | undefined;
  advanceMode?: QuizAdvanceMode | undefined;
  summaryDurationMs?: number | undefined;
  quizMasterRoleId?: string | undefined;
  format?: QuizFormat | undefined;
  winnerRoleId?: string | undefined;
  shuffleAnswers?: boolean | undefined;
  locale?: string | undefined;
  [jsonColumn: string]: unknown;
}

/** Manages per-guild quiz configuration in Azure Table Storage, supporting guild-level and bank-level config scopes. */
export class GuildQuizConfigStorage {
  private configClient: TableClient;

  /**
   * Creates a storage client using an explicit TableClient, a connection string, or the AZURE_STORAGE_CONNECTION_STRING env var.
   *
   * @param connectionString - The Azure Storage connection string.
   * @param tableClient - An optional pre-constructed TableClient instance.
   */
  constructor(connectionString?: string, tableClient?: TableClient) {
    if (tableClient) {
      this.configClient = tableClient;
    } else {
      connectionString ??= process.env.AZURE_STORAGE_CONNECTION_STRING;
      if (!connectionString) throw new Error("Invalid connection string");

      this.configClient = TableClient.fromConnectionString(connectionString, "GuildQuizConfig");
    }
  }

  /**
   * Ensures the backing Azure table exists, creating it if necessary.
   *
   * @returns A promise that resolves when the table exists.
   */
  public async initialize(): Promise<void> {
    return this.configClient.createTable();
  }

  /**
   * Retrieves the quiz config for a given guild and scope, returning undefined if none exists.
   *
   * @param guildId - The guild identifier.
   * @param scope - The configuration scope ("default" or a bank name).
   * @returns The quiz config if found, or undefined.
   */
  public async getConfig(guildId: string, scope: string): Promise<GuildQuizConfig | undefined> {
    try {
      const entity = await this.configClient.getEntity<TableEntity<GuildQuizConfigColumns>>(guildId, scope);
      return fromTableEntity(entity);
    } catch (error) {
      if (error instanceof RestError && error.statusCode === 404) {
        return undefined;
      }
      throw error;
    }
  }

  /**
   * Inserts or replaces a quiz config entry, keyed by guild ID and scope.
   *
   * @param config - The quiz config to upsert.
   * @returns A promise that resolves when the upsert completes.
   */
  public async upsertConfig(config: GuildQuizConfig): Promise<void> {
    // Replace rather than merge, so a list that shrinks does not leave stale JSON parts behind.
    await this.configClient.upsertEntity(toTableEntity(config), "Replace");
  }

  /**
   * Deletes the quiz config for a given guild and scope.
   *
   * @param guildId - The guild identifier.
   * @param scope - The configuration scope to delete.
   * @returns A promise that resolves when the deletion completes.
   */
  public async deleteConfig(guildId: string, scope: string): Promise<void> {
    await this.configClient.deleteEntity(guildId, scope);
  }

  /**
   * Merges guild-level and bank-level config with system defaults, returning a fully resolved config.
   * The quizmaster role only comes from the guild scope and rounds only from the bank scope.
   *
   * @param guildId - The guild identifier.
   * @param bankName - The optional question bank name to check for bank-level overrides.
   * @returns The fully resolved quiz config with all defaults applied.
   */
  public async getEffectiveConfig(guildId: string, bankName?: string): Promise<ResolvedQuizConfig> {
    const guildConfig = await this.getConfig(guildId, DefaultConfigScope);
    const bankConfig = bankName ? await this.getConfig(guildId, bankName) : undefined;
    const scoring = { ...defaultQuizConfig.scoring, ...guildConfig?.scoring, ...bankConfig?.scoring };

    return {
      defaultQuestionShowTimeMs:
        bankConfig?.defaultQuestionShowTimeMs ??
        guildConfig?.defaultQuestionShowTimeMs ??
        defaultQuizConfig.defaultQuestionShowTimeMs,
      advanceMode: bankConfig?.advanceMode ?? guildConfig?.advanceMode ?? defaultQuizConfig.advanceMode,
      interQuestionMessages:
        bankConfig?.interQuestionMessages ??
        guildConfig?.interQuestionMessages ??
        defaultQuizConfig.interQuestionMessages,
      summaryDurationMs:
        bankConfig?.summaryDurationMs ?? guildConfig?.summaryDurationMs ?? defaultQuizConfig.summaryDurationMs,
      quizMasterRoleId: guildConfig?.quizMasterRoleId ?? defaultQuizConfig.quizMasterRoleId,
      rounds: bankConfig?.rounds ?? defaultQuizConfig.rounds,
      scoring,
      format: bankConfig?.format ?? guildConfig?.format ?? defaultQuizConfig.format,
      teamRoleIds: bankConfig?.teamRoleIds ?? guildConfig?.teamRoleIds ?? defaultQuizConfig.teamRoleIds,
      winnerRoleId: guildConfig?.winnerRoleId ?? defaultQuizConfig.winnerRoleId,
      shuffleAnswers: bankConfig?.shuffleAnswers ?? guildConfig?.shuffleAnswers ?? defaultQuizConfig.shuffleAnswers,
      locale: guildConfig?.locale ?? defaultQuizConfig.locale,
    };
  }

  /**
   * Lists every guild's guild-wide config, for the scheduler.
   *
   * @returns The guild-scope configs.
   */
  public async listGuildConfigs(): Promise<GuildQuizConfig[]> {
    const configs: GuildQuizConfig[] = [];
    const entities = this.configClient.listEntities<TableEntity<GuildQuizConfigColumns>>({
      queryOptions: { filter: odata`RowKey eq ${DefaultConfigScope}` },
    });
    for await (const entity of entities) {
      configs.push(fromTableEntity(entity));
    }
    return configs;
  }
}

/**
 * Converts a GuildQuizConfig into an Azure Table entity with partition and row keys.
 *
 * @param config - The guild quiz config to convert.
 * @returns The Azure Table entity representation.
 */
function toTableEntity(config: GuildQuizConfig): TableEntity<GuildQuizConfigColumns> {
  return {
    partitionKey: config.guildId,
    rowKey: config.scope,
    guildId: config.guildId,
    scope: config.scope,
    defaultQuestionShowTimeMs: config.defaultQuestionShowTimeMs,
    advanceMode: config.advanceMode,
    summaryDurationMs: config.summaryDurationMs,
    quizMasterRoleId: config.quizMasterRoleId,
    format: config.format,
    winnerRoleId: config.winnerRoleId,
    shuffleAnswers: config.shuffleAnswers,
    locale: config.locale,
    ...toJsonProperties("interQuestionMessages", config.interQuestionMessages),
    ...toJsonProperties("rounds", config.rounds),
    ...toJsonProperties("scoring", config.scoring),
    ...toJsonProperties("teamRoleIds", config.teamRoleIds),
    ...toJsonProperties("schedules", config.schedules),
    ...toJsonProperties("lastWinnerUserIds", config.lastWinnerUserIds),
  };
}

/**
 * Converts an Azure Table entity back into a plain GuildQuizConfig object.
 *
 * @param entity - The Azure Table entity to convert.
 * @returns The plain GuildQuizConfig object.
 */
function fromTableEntity(entity: TableEntity<GuildQuizConfigColumns>): GuildQuizConfig {
  return {
    guildId: entity.partitionKey,
    scope: entity.rowKey,
    defaultQuestionShowTimeMs: entity.defaultQuestionShowTimeMs,
    advanceMode: entity.advanceMode,
    summaryDurationMs: entity.summaryDurationMs,
    quizMasterRoleId: entity.quizMasterRoleId,
    format: entity.format,
    winnerRoleId: entity.winnerRoleId,
    shuffleAnswers: entity.shuffleAnswers,
    locale: entity.locale,
    interQuestionMessages: fromJsonProperties<InterQuestionMessage[]>(entity, "interQuestionMessages"),
    rounds: fromJsonProperties<QuizRoundConfig[]>(entity, "rounds"),
    scoring: fromJsonProperties<Partial<ScoringRules>>(entity, "scoring"),
    teamRoleIds: fromJsonProperties<string[]>(entity, "teamRoleIds"),
    schedules: fromJsonProperties<QuizSchedule[]>(entity, "schedules"),
    lastWinnerUserIds: fromJsonProperties<string[]>(entity, "lastWinnerUserIds"),
  };
}