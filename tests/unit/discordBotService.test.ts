import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DiscordBotService, isPlayerInteraction } from "../../src/handlers/discordBotService.ts";
import { QuizMasterRoleName, type QuizMasterAccess } from "../../src/util/quizMasterAccess.ts";
import type { GuildQuizConfigStorage } from "../../src/util/guildQuizConfigStorage.ts";
import {
  createEphemeralResponse,
  generateErrorResponse,
} from "../../src/util/interactionHelpers.ts";
import {
  type APIInteraction,
  type APIRole,
  InteractionType,
  Routes,
} from "discord-api-types/v10";
import { GuildStorage } from "../../src/util/guildStorage.ts";
import { CommandManager } from "../../src/handlers/actions/commandManager.ts";
import { QuizManagerFactoryManager } from "../../src/handlers/quizManagerFactoryManager.ts";
import { MockQuizManager } from "./mocks/mockQuizManager.ts";
import { REST } from "@discordjs/rest";

vi.mock("@discordjs/rest");
vi.mock("../../src/util/interactionHelpers.ts");

describe("DiscordBotService", () => {
  let guildStorage: GuildStorage;
  let quizManager: QuizManagerFactoryManager;
  let commandManager: CommandManager;
  let service: DiscordBotService;
  let mockRest: REST;
  let configStorage: GuildQuizConfigStorage;
  let quizMasterAccess: QuizMasterAccess;

  beforeEach(() => {
    configStorage = {
      getConfig: vi.fn().mockResolvedValue(undefined),
      upsertConfig: vi.fn().mockResolvedValue(undefined),
    } as any as GuildQuizConfigStorage;
    quizMasterAccess = {
      getRoleId: vi.fn().mockResolvedValue("role-id"),
    } as any as QuizMasterAccess;

    guildStorage = {
      markGuildAsRegistered: vi.fn(),
      isGuildRegistered: vi.fn(),
    } as any as GuildStorage;

    quizManager = new QuizManagerFactoryManager(() => new MockQuizManager());

    commandManager = {
      registerGlobalCommands: vi.fn(),
      clearGuildCommands: vi.fn(),
      commandVersion: vi.fn(),
      handleInteraction: vi.fn(),
    } as any as CommandManager;

    mockRest = {
      get: vi.fn(),
      post: vi.fn(),
    } as any as REST;

    service = new DiscordBotService(
      guildStorage,
      quizManager,
      commandManager,
      mockRest,
      configStorage,
      quizMasterAccess,
    );
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  it("sets a guild up on its first interaction without registering commands there", async () => {
    const interaction = {
      guild_id: "guildId",
      type: InteractionType.MessageComponent,
      data: { custom_id: "answer_123" },
      channel: { id: "channel123", type: 0 },
      channel_id: "channel123",
    } as any as APIInteraction;

    guildStorage.isGuildRegistered = vi.fn().mockResolvedValue(false);

    await service.handleInteraction(interaction);

    expect(guildStorage.isGuildRegistered).toHaveBeenCalledWith("guildId");
    expect(guildStorage.markGuildAsRegistered).toHaveBeenCalledWith("guildId");
    expect(commandManager.registerGlobalCommands).not.toHaveBeenCalled();
  });

  describe("syncCommands", () => {
    beforeEach(() => {
      commandManager.commandVersion = vi.fn().mockReturnValue("v2");
      guildStorage.listRegisteredGuilds = vi.fn().mockResolvedValue(["g1", "gone"]);
      guildStorage.setCommandVersion = vi.fn();
    });

    it("registers the commands globally when they changed, and clears every server's old copies", async () => {
      guildStorage.getCommandVersion = vi.fn().mockResolvedValue("v1");
      vi.mocked(commandManager.clearGuildCommands).mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Missing Access"));
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

      expect(await service.syncCommands()).toBe(true);

      expect(commandManager.registerGlobalCommands).toHaveBeenCalled();
      expect(vi.mocked(commandManager.clearGuildCommands).mock.calls).toEqual([["g1"], ["gone"]]);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("guild gone"));
      expect(guildStorage.setCommandVersion).toHaveBeenCalledWith("v2");
      warn.mockRestore();
    });

    it("does nothing when Discord already has these commands", async () => {
      guildStorage.getCommandVersion = vi.fn().mockResolvedValue("v2");
      expect(await service.syncCommands()).toBe(false);
      expect(commandManager.registerGlobalCommands).not.toHaveBeenCalled();
    });
  });

  it("sends the buttons and form of a live question to the quiz manager", () => {
    const component = (custom_id: string) => ({ type: InteractionType.MessageComponent, data: { custom_id } }) as any as APIInteraction;
    expect(isPlayerInteraction(component("answer_q_a"))).toBe(true);
    expect(isPlayerInteraction(component("answertext_q"))).toBe(true);
    expect(isPlayerInteraction(component("hint_q"))).toBe(true);
    expect(isPlayerInteraction(component("practice_q_a_0_0"))).toBe(false);
    expect(
      isPlayerInteraction({ type: InteractionType.ModalSubmit, data: { custom_id: "answermodal_q" } } as any as APIInteraction),
    ).toBe(true);
    expect(
      isPlayerInteraction({ type: InteractionType.ModalSubmit, data: { custom_id: "edit_question_q" } } as any as APIInteraction),
    ).toBe(false);
  });

  it("should handle unknown interaction type", async () => {
    const interaction = {
      guild_id: "guildId",
      type: InteractionType.ApplicationCommand,
      data: { custom_id: "unknown_123" },
      channel: { id: "channel123", type: 0 },
      channel_id: "channel123",
    } as any as APIInteraction;
    guildStorage.isGuildRegistered = vi.fn().mockResolvedValue(true);
    commandManager.handleInteraction = vi.fn().mockResolvedValue(null);

    await service.handleInteraction(interaction);

    expect(createEphemeralResponse).toHaveBeenCalledWith(
      "Unknown command or interaction type.",
    );
  });

  it("should handle interaction errors", async () => {
    const interaction = {
      guild_id: "guildId",
      type: InteractionType.MessageComponent,
      data: { custom_id: "" },
      channel: { id: "channel123", type: 0 },
      channel_id: "channel123",
    } as any as APIInteraction;
    guildStorage.isGuildRegistered = vi.fn().mockResolvedValue(true);
    commandManager.handleInteraction = vi
      .fn()
      .mockRejectedValue(new Error("Test error"));

    await service.handleInteraction(interaction);

    expect(generateErrorResponse).toHaveBeenCalledWith(new Error("Test error"));
  });

  it("should handle interaction outside a guild", async () => {
    const interaction = {
      type: InteractionType.MessageComponent,
      data: { custom_id: "answer_123" },
      channel: { id: "channel123", type: 0 },
      channel_id: "channel123",
    } as any as APIInteraction;

    await service.handleInteraction(interaction);

    expect(createEphemeralResponse).toHaveBeenCalledWith(
      "This interaction must be performed within a guild.",
    );
  });

  it("should return a response when commandManager provides one", async () => {
    const interaction = {
      guild_id: "guildId",
      type: InteractionType.ApplicationCommand,
      data: { custom_id: "command_123" },
      channel: { id: "channel123", type: 0 },
      channel_id: "channel123",
    } as any as APIInteraction;
    const expectedResponse = { type: 4, data: { content: "Response" } };
    guildStorage.isGuildRegistered = vi.fn().mockResolvedValue(true);
    commandManager.handleInteraction = vi
      .fn()
      .mockResolvedValue(expectedResponse);

    const response = await service.handleInteraction(interaction);

    expect(response).toBe(expectedResponse);
  });

  describe("ensureQuizMasterRole", () => {
    it("should keep a quizmaster role that is already configured", async () => {
      vi.mocked(configStorage.getConfig).mockResolvedValue({
        guildId: "guildId",
        scope: "default",
        quizMasterRoleId: "configured-role",
      });

      await service.start("guildId");

      expect(quizMasterAccess.getRoleId).not.toHaveBeenCalled();
      expect(configStorage.upsertConfig).not.toHaveBeenCalled();
      expect(mockRest.post).not.toHaveBeenCalled();
    });

    it("should save an existing quizmaster role found by name, keeping the other settings", async () => {
      vi.mocked(configStorage.getConfig).mockResolvedValue({
        guildId: "guildId",
        scope: "default",
        summaryDurationMs: 3000,
      });
      vi.mocked(quizMasterAccess.getRoleId).mockResolvedValue("existing-role-id");

      await service.start("guildId");

      expect(mockRest.post).not.toHaveBeenCalled();
      expect(configStorage.upsertConfig).toHaveBeenCalledWith({
        guildId: "guildId",
        scope: "default",
        summaryDurationMs: 3000,
        quizMasterRoleId: "existing-role-id",
      });
    });

    it("should create the Quiz Master Discord role when the guild has none", async () => {
      vi.mocked(configStorage.getConfig).mockResolvedValue(undefined);
      vi.mocked(quizMasterAccess.getRoleId).mockResolvedValue(undefined);
      const newRole: Partial<APIRole> = { id: "new-role-id", name: QuizMasterRoleName };
      vi.mocked(mockRest.post).mockResolvedValue(newRole);
      vi.spyOn(console, "log").mockImplementation(() => {});

      await service.start("guildId");

      expect(mockRest.post).toHaveBeenCalledWith(Routes.guildRoles("guildId"), {
        body: {
          name: QuizMasterRoleName,
          color: 0x2ecc71,
          permissions: "0",
          mentionable: false,
          hoist: false,
        },
      });
      expect(configStorage.upsertConfig).toHaveBeenCalledWith({
        guildId: "guildId",
        scope: "default",
        quizMasterRoleId: "new-role-id",
      });
    });

    it("should handle errors gracefully without throwing", async () => {
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      vi.mocked(configStorage.getConfig).mockRejectedValue(new Error("Storage error"));

      await service.start("guildId");

      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining("Failed to set up the Quiz Master role"));
      expect(guildStorage.markGuildAsRegistered).toHaveBeenCalledWith("guildId");
      consoleSpy.mockRestore();
    });
  });
});
