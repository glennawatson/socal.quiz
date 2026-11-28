import { DiscordBotService } from "../handlers/discordBotService.ts";
import { QuestionStorage } from "./questionStorage.ts";
import { GuildStorage } from "./guildStorage.ts";
import { throwError } from "./errorHelpers.ts";
import { REST } from "@discordjs/rest";
import { DurableClient } from "durable-functions";
import { CommandManager } from "../handlers/actions/commandManager.ts";
import { QuizImageStorage } from "./quizImageStorage.ts";
import { DurableQuizManager } from "../handlers/durableQuizManager.ts";
import { QuizManagerFactoryManager } from "../handlers/quizManagerFactoryManager.ts";
import { OAuth2Relay } from "./oauth2Relay.ts";
import { GuildQuizConfigStorage } from "./guildQuizConfigStorage.ts";
import { QuizMasterAccess } from "./quizMasterAccess.ts";
import { PlayerStatsStorage } from "./playerStatsStorage.ts";
import { GameHistoryStorage } from "./gameHistoryStorage.ts";

/**
 * Singleton configuration class that initializes and holds all shared
 * service instances (storage clients, Discord REST, OAuth2, quiz managers, etc.).
 *
 * Call {@link Config.initialize} once at application startup before accessing
 * any static properties. Subsequent calls return the cached initialization promise.
 */
export class Config {
  public static token: string;
  public static clientId: string;
  public static publicKey: string;
  public static questionStorage: QuestionStorage;
  public static imageStorage: QuizImageStorage;
  public static guildStorage: GuildStorage;
  public static discordBotService: DiscordBotService;
  public static quizManagerFactory: QuizManagerFactoryManager;
  public static rest: REST;
  public static oauth2Relay: OAuth2Relay;
  public static guildQuizConfigStorage: GuildQuizConfigStorage;
  public static quizMasterAccess: QuizMasterAccess;
  public static playerStatsStorage: PlayerStatsStorage;
  public static gameHistoryStorage: GameHistoryStorage;
  /**
   * The latest Durable client a function passed in. Only functions with the Durable client input have one, and the
   * first request on a worker may come from one without it, so quiz managers read this when they are made.
   */
  public static durableClient: DurableClient | undefined;

  private static _initialized = false;
  private static _initializePromise: Promise<Config> | null = null;

  private constructor() {
    /* Private constructor */
  }

  /**
   * Initializes all shared service instances. Safe to call multiple times;
   * only the first invocation performs actual initialization.
   *
   * All parameters are optional and default to production values read from
   * environment variables. Override them in tests to inject mocks.
   *
   * @param durableClient - Azure Durable Functions client (required for production quiz orchestration).
   * @param token - Discord bot token. Defaults to `DISCORD_BOT_TOKEN` env var.
   * @param clientId - Discord application client ID. Defaults to `DISCORD_CLIENT_ID` env var.
   * @param publicKey - Discord application public key. Defaults to `DISCORD_PUBLIC_KEY` env var.
   * @param questionStorage - Override for the question storage instance.
   * @param guildStorage - Override for the guild storage instance.
   * @param imageStorage - Override for the quiz image storage instance.
   * @param quizManagerFactory - Override for the quiz manager factory.
   * @param discordBotService - Override for the Discord bot service.
   * @param oauth2Relay - Override for the OAuth2 relay instance.
   * @param defaultQuizMethodFactory - Factory function that creates the default quiz manager.
   * @param guildQuizConfigStorage - Override for the guild quiz config storage instance.
   * @returns A promise that resolves to the Config singleton.
   */
  public static async initialize(
    durableClient?: DurableClient,
    token?: string,
    clientId?: string,
    publicKey?: string,
    questionStorage?: QuestionStorage,
    guildStorage?: GuildStorage,
    imageStorage?: QuizImageStorage,
    quizManagerFactory?: QuizManagerFactoryManager,
    discordBotService?: DiscordBotService,
    oauth2Relay?: OAuth2Relay,
    defaultQuizMethodFactory = () =>
      new DurableQuizManager(
        Config.rest,
        Config.questionStorage,
        Config.durableClient ?? throwError("must have valid durable client"),
        Config.guildQuizConfigStorage,
      ),
    guildQuizConfigStorage?: GuildQuizConfigStorage,
  ): Promise<Config> {
    if (durableClient) {
      Config.durableClient = durableClient;
    }
    if (Config._initializePromise) {
      return Config._initializePromise;
    }

    Config._initializePromise = Config._doInitialize(
      durableClient,
      token,
      clientId,
      publicKey,
      questionStorage,
      guildStorage,
      imageStorage,
      quizManagerFactory,
      discordBotService,
      oauth2Relay,
      defaultQuizMethodFactory,
      guildQuizConfigStorage,
    ).catch((error: unknown) => {
      Config._initializePromise = null; // Reset the promise in case of error
      throw error;
    });

    return Config._initializePromise;
  }

  private static async _doInitialize(
    _durableClient: DurableClient | undefined,
    token: string | undefined,
    clientId: string | undefined,
    publicKey: string | undefined,
    questionStorage: QuestionStorage | undefined,
    guildStorage: GuildStorage | undefined,
    imageStorage: QuizImageStorage | undefined,
    quizManagerFactory: QuizManagerFactoryManager | undefined,
    discordBotService: DiscordBotService | undefined,
    oauth2Relay: OAuth2Relay | undefined,
    defaultQuizMethodFactory: () => DurableQuizManager,
    guildQuizConfigStorage: GuildQuizConfigStorage | undefined,
  ): Promise<Config> {
    if (Config._initialized) {
      return new Config();
    }

    Config.token = token ?? getEnvVarOrDefault("DISCORD_BOT_TOKEN");
    Config.rest = new REST({ version: "10" }).setToken(Config.token);
    Config.clientId = clientId ?? getEnvVarOrDefault("DISCORD_CLIENT_ID");
    Config.publicKey =
      publicKey ?? getEnvVarOrDefault("DISCORD_PUBLIC_KEY");

    Config.oauth2Relay =
      oauth2Relay ??
        new OAuth2Relay(
          getEnvVarOrDefault("DISCORD_CLIENT_ID"),
          getEnvVarOrDefault("DISCORD_CLIENT_SECRET"),
        );

    Config.imageStorage = imageStorage ?? new QuizImageStorage(getEnvVarOrDefault("AZURE_STORAGE_CONNECTION_STRING"));

    Config.questionStorage =
      questionStorage ?? new QuestionStorage(Config.imageStorage);
    Config.guildStorage = guildStorage ?? new GuildStorage(getEnvVarOrDefault("AZURE_STORAGE_CONNECTION_STRING"));
    Config.guildQuizConfigStorage = guildQuizConfigStorage ?? new GuildQuizConfigStorage(getEnvVarOrDefault("AZURE_STORAGE_CONNECTION_STRING"));
    Config.quizManagerFactory =
      quizManagerFactory ??
      new QuizManagerFactoryManager(defaultQuizMethodFactory);
    Config.quizMasterAccess = new QuizMasterAccess(Config.guildQuizConfigStorage, Config.rest);
    Config.playerStatsStorage = new PlayerStatsStorage(getEnvVarOrDefault("AZURE_STORAGE_CONNECTION_STRING"));
    Config.gameHistoryStorage = new GameHistoryStorage(getEnvVarOrDefault("AZURE_STORAGE_CONNECTION_STRING"));
    Config.discordBotService =
      discordBotService ??
      new DiscordBotService(
        Config.guildStorage,
        Config.quizManagerFactory,
        new CommandManager(
          Config.quizManagerFactory,
          Config.questionStorage,
          Config.clientId,
          Config.rest,
          Config.quizMasterAccess,
          Config.guildQuizConfigStorage,
          Config.playerStatsStorage,
          // Optional: without it /web_editor explains that the website is not set up.
          process.env.WEB_CLIENT_URL,
          Config.gameHistoryStorage,
        ),
        Config.rest,
        Config.guildQuizConfigStorage,
        Config.quizMasterAccess,
      );

    await Config.questionStorage.initialize();
    await Config.guildStorage.initialize();
    await Config.guildQuizConfigStorage.initialize();
    await Config.playerStatsStorage.initialize();
    await Config.gameHistoryStorage.initialize();

    Config._initialized = true;
    return new Config();
  }
}

function getEnvVarOrDefault(varName: string): string {
  const value = process.env[varName];
  if (!value) {
    throwError(`Environment variable ${varName} is missing.`);
  }
  return value;
}