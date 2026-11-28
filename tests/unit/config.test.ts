import { beforeEach, describe, expect, it, vi } from "vitest";
import { Config } from "../../src/util/config.ts";
import { DiscordBotService } from "../../src/handlers/discordBotService.ts";
import { QuestionStorage } from "../../src/util/questionStorage.ts";
import { GuildStorage } from "../../src/util/guildStorage.ts";
import { CommandManager } from "../../src/handlers/actions/commandManager.ts";
import { REST } from "@discordjs/rest";
import { QuizImageStorage } from "../../src/util/quizImageStorage.ts";
import { QuizManagerFactoryManager } from "../../src/handlers/quizManagerFactoryManager.ts";
import type { DurableClient } from "durable-functions";
import { DurableQuizManager } from "../../src/handlers/durableQuizManager.ts";
import { GuildQuizConfigStorage } from "../../src/util/guildQuizConfigStorage.ts";
import type { QuizMasterAccess } from "../../src/util/quizMasterAccess.ts";

vi.mock("@discordjs/rest");
vi.mock("../../src/handlers/discordBotService.ts");
vi.mock("../../src/util/questionStorage.ts");
vi.mock("../../src/util/quizImageStorage.ts");
vi.mock("../../src/util/guildStorage.ts");
vi.mock("../../src/util/guildQuizConfigStorage.ts");
vi.mock("../../src/util/playerStatsStorage.ts");
vi.mock("../../src/util/gameHistoryStorage.ts");
vi.mock("../../src/util/oauth2Relay.ts");
vi.mock("../../src/util/errorHelpers.ts", () => ({
  throwError: vi.fn((msg: string): never => {
    throw new Error(msg);
  }),
}));

/** The storage and service objects a test passes to Config.initialize. */
function makeParts() {
  const imageStorage = new QuizImageStorage("mock-connection-string", "mock-key", "mock-name");
  const questionStorage = new QuestionStorage(imageStorage);
  const guildStorage = new GuildStorage();
  const configStorage = new GuildQuizConfigStorage();
  const factory = new QuizManagerFactoryManager(
    () => new DurableQuizManager(new REST(), questionStorage, {} as DurableClient, configStorage),
  );
  const commandManager = new CommandManager(factory, questionStorage, "mockClientId", new REST(), {} as QuizMasterAccess, configStorage);
  const botService = new DiscordBotService(guildStorage, factory, commandManager, new REST(), configStorage, {} as QuizMasterAccess);
  return { imageStorage, questionStorage, guildStorage, factory, botService };
}

describe("Config", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Config["_initialized"] = false;
    Config["_initializePromise"] = null;

    process.env.DISCORD_BOT_TOKEN = "test-bot-token";
    process.env.DISCORD_CLIENT_ID = "test-client-id";
    process.env.DISCORD_PUBLIC_KEY = "test-public-key";
    process.env.DISCORD_CLIENT_SECRET = "test-client-secret";
    process.env.AZURE_STORAGE_CONNECTION_STRING = "test-connection-string";
    process.env.AZURE_STORAGE_ACCOUNT_KEY = "test-account-key";
    process.env.AZURE_STORAGE_ACCOUNT_NAME = "test-account-name";
  });

  it("uses the quiz manager factory it is given", async () => {
    const parts = makeParts();
    await Config.initialize(
      undefined,
      "mockToken",
      "mockClientId",
      "mockPublicKey",
      parts.questionStorage,
      parts.guildStorage,
      parts.imageStorage,
      parts.factory,
      parts.botService,
    );

    expect(Config.quizManagerFactory).toBe(parts.factory);
  });

  it("fails to make a quiz manager without a durable client", async () => {
    await Config.initialize(undefined, "mockToken", "mockClientId", "mockPublicKey");
    await expect(Config.quizManagerFactory.getQuizManager("123")).rejects.toThrow("must have valid durable client");
  });

  it("creates a quiz manager factory when none is given", async () => {
    const parts = makeParts();
    await Config.initialize(
      {} as DurableClient,
      "mockToken",
      "mockClientId",
      "mockPublicKey",
      parts.questionStorage,
      parts.guildStorage,
      parts.imageStorage,
      undefined,
      parts.botService,
    );

    expect(Config.quizManagerFactory).toBeInstanceOf(QuizManagerFactoryManager);
  });

  it("keeps the values it is given", async () => {
    const parts = makeParts();
    await Config.initialize(
      undefined,
      "mockToken",
      "mockClientId",
      "mockPublicKey",
      parts.questionStorage,
      parts.guildStorage,
      parts.imageStorage,
      parts.factory,
      parts.botService,
    );

    expect(Config.token).toBe("mockToken");
    expect(Config.clientId).toBe("mockClientId");
    expect(Config.publicKey).toBe("mockPublicKey");
    expect(Config.questionStorage).toBe(parts.questionStorage);
    expect(Config.guildStorage).toBe(parts.guildStorage);
    expect(Config.discordBotService).toBe(parts.botService);
  });

  it.each(["DISCORD_BOT_TOKEN", "DISCORD_CLIENT_ID", "DISCORD_PUBLIC_KEY"])("fails when %s is missing", async (name) => {
    const originalEnv = { ...process.env };
    delete process.env[name];

    await expect(Config.initialize()).rejects.toThrow(`Environment variable ${name} is missing.`);

    process.env = originalEnv;
  });

  it("initializes once", async () => {
    const parts = makeParts();
    const args = [
      undefined,
      "mockToken",
      "mockClientId",
      "mockPublicKey",
      parts.questionStorage,
      parts.guildStorage,
      parts.imageStorage,
      parts.factory,
      parts.botService,
    ] as const;

    await Config.initialize(...args);
    const first = Config["_initializePromise"];
    await Config.initialize(...args);

    expect(Config["_initializePromise"]).toBe(first);
  });

  it("returns the existing configuration once initialized", async () => {
    Config["_initialized"] = true;
    expect(await Config.initialize()).toBeInstanceOf(Config);
  });

  it("builds the bot service with the guild config and quizmaster access when none is given", async () => {
    const parts = makeParts();
    vi.mocked(DiscordBotService).mockClear();

    await Config.initialize(
      undefined,
      "mockToken",
      "mockClientId",
      "mockPublicKey",
      parts.questionStorage,
      parts.guildStorage,
      parts.imageStorage,
      parts.factory,
    );

    expect(Config.discordBotService).toBeInstanceOf(DiscordBotService);
    expect(DiscordBotService).toHaveBeenCalledTimes(1);
    const callArgs = vi.mocked(DiscordBotService).mock.calls[0];
    expect(callArgs).toHaveLength(6);
    expect(callArgs?.[0]).toBe(parts.guildStorage);
    expect(callArgs?.[1]).toBe(parts.factory);
    expect(callArgs?.[4]).toBe(Config.guildQuizConfigStorage);
    expect(callArgs?.[5]).toBe(Config.quizMasterAccess);
  });
});
