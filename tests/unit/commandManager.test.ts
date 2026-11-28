import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type APIChatInputApplicationCommandInteraction,
  type APIInteractionResponse,
  type APIModalSubmitInteraction,
  ApplicationCommandType,
  ChannelType,
  InteractionResponseType,
  InteractionType,
  Locale,
  MessageFlags,
} from "discord-api-types/v10";
import { CommandManager } from "../../src/handlers/actions/commandManager.ts";
import { createEphemeralResponse } from "../../src/util/interactionHelpers.ts";
import { SlashCommandBuilder } from "@discordjs/builders";
import { type IModalHandlerCommand } from "../../src/handlers/actions/discordCommand.interfaces.ts";
import { QuizMasterAccess } from "../../src/util/quizMasterAccess.ts";
import { defaultQuizConfig } from "../../src/quizConfig.interfaces.ts";

const quizMasterDenied =
  "Only quizmasters can use this command. Ask a server manager to give you the quizmaster role.";

describe("CommandManager", () => {
  let commandManager: CommandManager;
  const clientId = "testClientId";
  const guildId = "testGuildId";
  let putSpy: any;
  let quizMasterRoleId: string | undefined;
  let configStorageMock: any;
  let quizMasterAccess: QuizMasterAccess;

  beforeEach(() => {
    quizMasterRoleId = undefined;
    const botServiceMock = {
      // Mock any methods or properties used from DiscordBotService
    } as any;

    const questionStorageMock = {
      getQuestionBankNames: vi.fn().mockResolvedValue([]),
    } as any;

    const restMock = {
      put: vi.fn().mockResolvedValue({}),
      post: vi.fn().mockResolvedValue({}),
      get: vi.fn().mockResolvedValue([]),
    } as any;

    putSpy = restMock.put;

    configStorageMock = {
      getEffectiveConfig: vi.fn(async () => ({ ...defaultQuizConfig, quizMasterRoleId })),
      getConfig: vi.fn().mockResolvedValue(undefined),
      upsertConfig: vi.fn().mockResolvedValue(undefined),
    };
    quizMasterAccess = new QuizMasterAccess(configStorageMock, restMock);

    commandManager = new CommandManager(
      botServiceMock,
      questionStorageMock,
      clientId,
      restMock,
      quizMasterAccess,
      configStorageMock,
    );
  });

  describe("handleInteraction", () => {
    it("should handle unknown interaction type", async () => {
      const interaction = {
        type: InteractionType.Ping,
      };

      const response = await commandManager.handleInteraction(
        interaction as any,
      );

      expect(response).toEqual({
        type: InteractionResponseType.ChannelMessageWithSource,
        data: {
          content: "Unknown command!",
          flags: MessageFlags.Ephemeral,
        },
      });
    });

    it("should handle unknown command for ApplicationCommand", async () => {
      // noinspection JSDeprecatedSymbols
      const interaction: APIChatInputApplicationCommandInteraction = {
        app_permissions: "",
        application_id: "",
        authorizing_integration_owners: {},
        channel: { id: "123", type: ChannelType.GuildVoice },
        channel_id: "123",
        entitlements: [],
        id: "",
        locale: Locale.EnglishUS,
        token: "",
        version: 1,
        attachment_size_limit: 8388608,
        type: InteractionType.ApplicationCommand,
        data: {
          name: "unknownCommand",
          id: "",
          type: ApplicationCommandType.ChatInput,
        },
      };

      const response = await commandManager.handleInteraction(
        interaction as any,
      );

      expect(response).toEqual(
        createEphemeralResponse("could not find command: unknownCommand"),
      );
    });

    it("should handle unknown command for ModalSubmit", async () => {
      const interaction = {
        type: InteractionType.ModalSubmit,
        data: {
          custom_id: "unknownModal",
        },
      };

      const response = await commandManager.handleInteraction(
        interaction as any,
      );

      expect(response).toEqual(
        createEphemeralResponse("could not find modal: unknownModal"),
      );
    });

    // Additional test cases to cover uncovered lines
    it("should execute the command for ApplicationCommand interaction", async () => {
      const mockCommand = {
        data: () =>
          new SlashCommandBuilder()
            .setName("test")
            .setDescription("A test command"),
        execute: vi.fn().mockResolvedValue({
          type: InteractionResponseType.ChannelMessageWithSource,
          data: {
            content: "Command executed!",
          },
        }),
        name: "test",
      };

      commandManager.registerCommand(mockCommand);

      const interaction: APIChatInputApplicationCommandInteraction = {
        app_permissions: "",
        application_id: "",
        authorizing_integration_owners: {},
        channel: { id: "123", type: ChannelType.GuildVoice },
        channel_id: "123",
        entitlements: [],
        id: "",
        locale: Locale.EnglishUS,
        token: "",
        version: 1,
        attachment_size_limit: 8388608,
        type: InteractionType.ApplicationCommand,
        data: {
          name: "test",
          id: "",
          type: ApplicationCommandType.ChatInput,
        },
      };

      const response = await commandManager.handleInteraction(
        interaction as any,
      );

      expect(response).toEqual({
        type: InteractionResponseType.ChannelMessageWithSource,
        data: {
          content: "Command executed!",
        },
      });
      expect(mockCommand.execute).toHaveBeenCalledWith(interaction);
    });

    it("should handle modal submit interaction", async () => {
      const mockModalCommand: IModalHandlerCommand = {
        execute(
          _: APIChatInputApplicationCommandInteraction,
        ): Promise<APIInteractionResponse> {
          return Promise.resolve({} as unknown as APIInteractionResponse);
        },
        data: () =>
          new SlashCommandBuilder()
            .setName("testModal")
            .setDescription("A test modal command"),
        handleModalSubmit: vi.fn().mockResolvedValue({
          type: InteractionResponseType.ChannelMessageWithSource,
          data: {
            content: "Modal handled!",
          },
        }),
        name: "testModal",
      };

      commandManager.registerCommand(mockModalCommand);

      const interaction: APIModalSubmitInteraction = {
        app_permissions: "",
        application_id: "",
        authorizing_integration_owners: {},
        channel: { id: "123", type: ChannelType.GuildVoice },
        channel_id: "123",
        entitlements: [],
        id: "",
        locale: Locale.EnglishUS,
        token: "",
        version: 1,
        attachment_size_limit: 8388608,
        type: InteractionType.ModalSubmit,
        data: {
          custom_id: "testModal",
          components: [],
        },
      };

      const response = await commandManager.handleInteraction(
        interaction as any,
      );

      expect(response).toEqual({
        type: InteractionResponseType.ChannelMessageWithSource,
        data: {
          content: "Modal handled!",
        },
      });
      expect(mockModalCommand.handleModalSubmit).toHaveBeenCalledWith(
        interaction,
      );
    });

    it("should deny modal submit for admin command without permission", async () => {
      const mockModalCommand: IModalHandlerCommand = {
        execute(
          _: APIChatInputApplicationCommandInteraction,
        ): Promise<APIInteractionResponse> {
          return Promise.resolve({} as unknown as APIInteractionResponse);
        },
        data: () =>
          new SlashCommandBuilder()
            .setName("add_question_to_bank")
            .setDescription("An admin modal command"),
        handleModalSubmit: vi.fn().mockResolvedValue({
          type: InteractionResponseType.ChannelMessageWithSource,
          data: {
            content: "Should not reach here",
          },
        }),
        name: "add_question_to_bank",
      };

      commandManager.registerCommand(mockModalCommand);

      const interaction: APIModalSubmitInteraction = {
        app_permissions: "",
        application_id: "",
        authorizing_integration_owners: {},
        channel: { id: "123", type: ChannelType.GuildVoice },
        channel_id: "123",
        entitlements: [],
        id: "",
        locale: Locale.EnglishUS,
        token: "",
        version: 1,
        attachment_size_limit: 8388608,
        type: InteractionType.ModalSubmit,
        data: {
          custom_id: "add_question_to_bank",
          components: [],
        },
        member: {
          user: {
            id: "user-id",
            username: "username",
            discriminator: "0001",
            avatar: "avatar-hash",
            global_name: "user-id",
          },
          roles: [],
          premium_since: null,
          permissions: "0",
          pending: false,
          mute: false,
          deaf: false,
          joined_at: "",
          flags: 0,
        },
      };

      const response = await commandManager.handleInteraction(
        interaction as any,
      );

      expect(response).toEqual(createEphemeralResponse(quizMasterDenied));
      expect(mockModalCommand.handleModalSubmit).not.toHaveBeenCalled();
    });

    it("should allow modal submit for admin command with the guild's quizmaster role", async () => {
      quizMasterRoleId = "quiz-admin-role-id";

      const mockModalCommand: IModalHandlerCommand = {
        execute(
          _: APIChatInputApplicationCommandInteraction,
        ): Promise<APIInteractionResponse> {
          return Promise.resolve({} as unknown as APIInteractionResponse);
        },
        data: () =>
          new SlashCommandBuilder()
            .setName("add_question_to_bank")
            .setDescription("An admin modal command"),
        handleModalSubmit: vi.fn().mockResolvedValue({
          type: InteractionResponseType.ChannelMessageWithSource,
          data: {
            content: "Modal handled with role!",
          },
        }),
        name: "add_question_to_bank",
      };

      commandManager.registerCommand(mockModalCommand);

      const interaction: APIModalSubmitInteraction = {
        app_permissions: "",
        application_id: "",
        authorizing_integration_owners: {},
        channel: { id: "123", type: ChannelType.GuildVoice },
        channel_id: "123",
        entitlements: [],
        id: "",
        locale: Locale.EnglishUS,
        token: "",
        version: 1,
        attachment_size_limit: 8388608,
        type: InteractionType.ModalSubmit,
        guild_id: "guild1",
        data: {
          custom_id: "add_question_to_bank",
          components: [],
        },
        member: {
          user: {
            id: "user-id",
            username: "username",
            discriminator: "0001",
            avatar: "avatar-hash",
            global_name: "user-id",
          },
          roles: ["quiz-admin-role-id"],
          premium_since: null,
          permissions: "0",
          pending: false,
          mute: false,
          deaf: false,
          joined_at: "",
          flags: 0,
        },
      };

      const response = await commandManager.handleInteraction(
        interaction as any,
      );

      expect(response).toEqual({
        type: InteractionResponseType.ChannelMessageWithSource,
        data: {
          content: "Modal handled with role!",
        },
      });
      expect(mockModalCommand.handleModalSubmit).toHaveBeenCalledWith(
        interaction,
      );
    });

    it("should allow ApplicationCommand for admin command with MANAGE_GUILD permission", async () => {
      const mockCommand = {
        data: () =>
          new SlashCommandBuilder()
            .setName("start_quiz")
            .setDescription("Start quiz"),
        execute: vi.fn().mockResolvedValue({
          type: InteractionResponseType.ChannelMessageWithSource,
          data: { content: "Started!" },
        }),
        name: "start_quiz",
      };

      commandManager.registerCommand(mockCommand);

      const MANAGE_GUILD = (1n << 5n).toString();
      const interaction: APIChatInputApplicationCommandInteraction = {
        app_permissions: "",
        application_id: "",
        authorizing_integration_owners: {},
        channel: { id: "123", type: ChannelType.GuildVoice },
        channel_id: "123",
        entitlements: [],
        id: "",
        locale: Locale.EnglishUS,
        token: "",
        version: 1,
        attachment_size_limit: 8388608,
        type: InteractionType.ApplicationCommand,
        data: {
          name: "start_quiz",
          id: "",
          type: ApplicationCommandType.ChatInput,
        },
        member: {
          user: {
            id: "user-id",
            username: "username",
            discriminator: "0001",
            avatar: "avatar-hash",
            global_name: "user-id",
          },
          roles: [],
          premium_since: null,
          permissions: MANAGE_GUILD,
          pending: false,
          mute: false,
          deaf: false,
          joined_at: "",
          flags: 0,
        },
      };

      const response = await commandManager.handleInteraction(
        interaction as any,
      );

      expect(response).toEqual({
        type: InteractionResponseType.ChannelMessageWithSource,
        data: { content: "Started!" },
      });
      expect(mockCommand.execute).toHaveBeenCalledWith(interaction);
    });

    it("should deny ApplicationCommand for admin command without permission", async () => {
      const mockCommand = {
        data: () =>
          new SlashCommandBuilder()
            .setName("start_quiz")
            .setDescription("Start quiz"),
        execute: vi.fn().mockResolvedValue({
          type: InteractionResponseType.ChannelMessageWithSource,
          data: { content: "Started!" },
        }),
        name: "start_quiz",
      };

      commandManager.registerCommand(mockCommand);

      const interaction: APIChatInputApplicationCommandInteraction = {
        app_permissions: "",
        application_id: "",
        authorizing_integration_owners: {},
        channel: { id: "123", type: ChannelType.GuildVoice },
        channel_id: "123",
        entitlements: [],
        id: "",
        locale: Locale.EnglishUS,
        token: "",
        version: 1,
        attachment_size_limit: 8388608,
        type: InteractionType.ApplicationCommand,
        data: {
          name: "start_quiz",
          id: "",
          type: ApplicationCommandType.ChatInput,
        },
        member: {
          user: {
            id: "user-id",
            username: "username",
            discriminator: "0001",
            avatar: "avatar-hash",
            global_name: "user-id",
          },
          roles: [],
          premium_since: null,
          permissions: "0",
          pending: false,
          mute: false,
          deaf: false,
          joined_at: "",
          flags: 0,
        },
      };

      const response = await commandManager.handleInteraction(
        interaction as any,
      );

      expect(response).toEqual(createEphemeralResponse(quizMasterDenied));
      expect(mockCommand.execute).not.toHaveBeenCalled();
    });

    const memberInteraction = (name: string, member: { roles: string[]; permissions: string }) =>
      ({
        type: InteractionType.ApplicationCommand,
        guild_id: "guild1",
        channel: { id: "123", type: ChannelType.GuildText },
        data: { name, id: "", type: ApplicationCommandType.ChatInput },
        member: { user: { id: "user-id" }, ...member },
      }) as any;

    const registerStub = (name: string) => {
      const command = {
        data: () => new SlashCommandBuilder().setName(name).setDescription(name),
        execute: vi.fn().mockResolvedValue(createEphemeralResponse("ran")),
        name,
      };
      commandManager.registerCommand(command);
      return command;
    };

    it("should let a member of a role named Quiz Master run quiz commands when no role is configured", async () => {
      const command = registerStub("skip_round");
      const restWithRoles = { get: vi.fn().mockResolvedValue([{ id: "qm-role", name: "Quiz Master" }]) } as any;
      const cm = new CommandManager(
        {} as any,
        {} as any,
        clientId,
        restWithRoles,
        new QuizMasterAccess(configStorageMock, restWithRoles),
        configStorageMock,
      );
      cm.registerCommand(command);

      const response = await cm.handleInteraction(memberInteraction("skip_round", { roles: ["qm-role"], permissions: "0" }));

      expect(response).toEqual(createEphemeralResponse("ran"));
    });

    it("should only let members with Manage Server set the quizmaster role", async () => {
      const command = registerStub("set_quizmaster_role");
      quizMasterRoleId = "qm-role";

      const denied = await commandManager.handleInteraction(
        memberInteraction("set_quizmaster_role", { roles: ["qm-role"], permissions: "0" }),
      );
      expect(denied).toEqual(createEphemeralResponse("You need the Manage Server permission to use this command."));
      expect(command.execute).not.toHaveBeenCalled();

      const allowed = await commandManager.handleInteraction(
        memberInteraction("set_quizmaster_role", { roles: [], permissions: (1n << 5n).toString() }),
      );
      expect(allowed).toEqual(createEphemeralResponse("ran"));
    });

    it("should route a modal whose custom ID carries data to its command and check quizmaster access", async () => {
      const handleModalSubmit = vi.fn().mockResolvedValue(createEphemeralResponse("edited"));
      const editCommand = {
        data: () => new SlashCommandBuilder().setName("edit_question").setDescription("edit"),
        execute: vi.fn(),
        handleModalSubmit,
        name: "edit_question",
      };
      commandManager.registerCommand(editCommand);
      const shorterCommand: IModalHandlerCommand = { ...editCommand, name: "edit", handleModalSubmit: vi.fn() };
      commandManager.registerCommand(shorterCommand);

      const modal = (permissions: string) =>
        ({
          type: InteractionType.ModalSubmit,
          guild_id: "guild1",
          data: { custom_id: "edit_question_q-1_my_bank", components: [] },
          member: { user: { id: "u" }, roles: [], permissions },
        }) as any;

      expect(await commandManager.handleInteraction(modal("0"))).toEqual(createEphemeralResponse(quizMasterDenied));
      expect(handleModalSubmit).not.toHaveBeenCalled();

      expect(await commandManager.handleInteraction(modal((1n << 5n).toString()))).toEqual(createEphemeralResponse("edited"));
    });

    it("routes a command's own buttons to it, and explains a button nobody handles", async () => {
      const handleComponent = vi.fn().mockResolvedValue(createEphemeralResponse("pressed"));
      commandManager.registerCommand({
        data: () => new SlashCommandBuilder().setName("practice").setDescription("p"),
        execute: vi.fn(),
        handleComponent,
        name: "practice",
      } as any);
      const press = (custom_id: string) => ({ type: InteractionType.MessageComponent, data: { custom_id } }) as any;

      expect(await commandManager.handleInteraction(press("practice_q_a_0_0"))).toEqual(createEphemeralResponse("pressed"));
      expect(await commandManager.handleInteraction(press("mystery_1"))).toEqual(
        createEphemeralResponse("This button is no longer active."),
      );
    });

    it("registers the quiz controls, practice, and the stats commands when stats are available", async () => {
      const withStats = new CommandManager(
        {} as any,
        { getQuestionBankNames: vi.fn() } as any,
        clientId,
        { put: putSpy } as any,
        quizMasterAccess,
        configStorageMock,
        {} as any,
      );
      await withStats.registerDefaultCommands(guildId);
      const names = (putSpy.mock.calls.at(-1)[1].body as { name: string }[]).map((c) => c.name);
      expect(names).toEqual(
        expect.arrayContaining(["extend_time", "pause_quiz", "resume_quiz", "practice", "web_editor", "leaderboard", "stats"]),
      );
    });

    it("registers the maintenance commands, with /void_game only when the game history is available", async () => {
      const names = async (gameHistory: unknown) => {
        const manager = new CommandManager(
          {} as any,
          { getQuestionBankNames: vi.fn() } as any,
          clientId,
          { put: putSpy } as any,
          quizMasterAccess,
          configStorageMock,
          {} as any,
          undefined,
          gameHistory as any,
        );
        await manager.registerDefaultCommands(guildId);
        return (putSpy.mock.calls.at(-1)[1].body as { name: string }[]).map((c) => c.name);
      };

      expect(await names({})).toEqual(expect.arrayContaining(["adjust_player", "adjust_stats", "reset_stats", "void_game"]));
      expect(await names(undefined)).not.toContain("void_game");
    });

    it.each([
      "start_quiz",
      "stop_quiz",
      "next_question",
      "skip_round",
      "extend_time",
      "pause_quiz",
      "resume_quiz",
      "add_question_to_bank",
      "edit_question",
      "delete_question_from_bank",
      "delete_question_bank",
      "web_editor",
      "adjust_player",
      "adjust_stats",
      "reset_stats",
      "void_game",
    ])("lets only quizmasters use /%s: the configured role is allowed, other members are refused", async (name) => {
      quizMasterRoleId = "qm-role";
      const command = registerStub(name);

      expect(await commandManager.handleInteraction(memberInteraction(name, { roles: ["other"], permissions: "0" }))).toEqual(
        createEphemeralResponse(quizMasterDenied),
      );
      expect(command.execute).not.toHaveBeenCalled();

      expect(await commandManager.handleInteraction(memberInteraction(name, { roles: ["qm-role"], permissions: "0" }))).toEqual(
        createEphemeralResponse("ran"),
      );
      expect(command.execute).toHaveBeenCalledTimes(1);
    });

    it("lets only quizmasters extend, pause and resume", async () => {
      for (const name of ["extend_time", "pause_quiz", "resume_quiz"]) {
        registerStub(name);
        expect(await commandManager.handleInteraction(memberInteraction(name, { roles: [], permissions: "0" }))).toEqual(
          createEphemeralResponse(quizMasterDenied),
        );
      }
    });

    it("should let anyone use commands that are not restricted", async () => {
      const command = registerStub("open_command");

      const response = await commandManager.handleInteraction(
        memberInteraction("open_command", { roles: [], permissions: "0" }),
      );

      expect(response).toEqual(createEphemeralResponse("ran"));
      expect(command.execute).toHaveBeenCalled();
    });
  });

  describe("autocomplete", () => {
    it("should return matching bank names for bankname autocomplete", async () => {
      const questionStorageMock = {
        getQuestionBankNames: vi.fn().mockResolvedValue(["trivia", "history", "science"]),
      } as any;

      const restMock = { put: vi.fn().mockResolvedValue({}), post: vi.fn().mockResolvedValue({}) } as any;
      const cm = new CommandManager({} as any, questionStorageMock, clientId, restMock, quizMasterAccess, configStorageMock);

      const interaction = {
        type: InteractionType.ApplicationCommandAutocomplete,
        guild_id: "guild1",
        data: {
          name: "start_quiz",
          options: [
            { name: "bankname", type: 3, value: "tri", focused: true },
          ],
        },
      };

      const response = await cm.handleInteraction(interaction as any);

      expect(response).toEqual({
        type: InteractionResponseType.ApplicationCommandAutocompleteResult,
        data: { choices: [{ name: "trivia", value: "trivia" }] },
      });
    });

    it("should return empty choices when no guild_id", async () => {
      const interaction = {
        type: InteractionType.ApplicationCommandAutocomplete,
        guild_id: undefined,
        data: {
          name: "start_quiz",
          options: [
            { name: "bankname", type: 3, value: "tri", focused: true },
          ],
        },
      };

      const response = await commandManager.handleInteraction(interaction as any);

      expect(response).toEqual({
        type: InteractionResponseType.ApplicationCommandAutocompleteResult,
        data: { choices: [] },
      });
    });

    it("should return empty choices when focused option is not bankname", async () => {
      const questionStorageMock = {
        getQuestionBankNames: vi.fn().mockResolvedValue(["trivia"]),
      } as any;

      const restMock = { put: vi.fn().mockResolvedValue({}), post: vi.fn().mockResolvedValue({}) } as any;
      const cm = new CommandManager({} as any, questionStorageMock, clientId, restMock, quizMasterAccess, configStorageMock);

      const interaction = {
        type: InteractionType.ApplicationCommandAutocomplete,
        guild_id: "guild1",
        data: {
          name: "start_quiz",
          options: [
            { name: "mode", type: 3, value: "au", focused: true },
          ],
        },
      };

      const response = await cm.handleInteraction(interaction as any);

      expect(response).toEqual({
        type: InteractionResponseType.ApplicationCommandAutocompleteResult,
        data: { choices: [] },
      });
    });

    it("should delegate to command handleAutocomplete if available", async () => {
      const mockAutocompleteData = { choices: [{ name: "custom", value: "custom" }] };
      const mockCommand = {
        data: () => new SlashCommandBuilder().setName("test_cmd").setDescription("test"),
        execute: vi.fn(),
        handleAutocomplete: vi.fn().mockResolvedValue(mockAutocompleteData),
        name: "test_cmd",
      };

      commandManager.registerCommand(mockCommand);

      const interaction = {
        type: InteractionType.ApplicationCommandAutocomplete,
        guild_id: "guild1",
        data: {
          name: "test_cmd",
          options: [
            { name: "bankname", type: 3, value: "c", focused: true },
          ],
        },
      };

      const response = await commandManager.handleInteraction(interaction as any);

      expect(mockCommand.handleAutocomplete).toHaveBeenCalledWith(interaction);
      expect(response).toEqual({
        type: InteractionResponseType.ApplicationCommandAutocompleteResult,
        data: mockAutocompleteData,
      });
    });
  });

  describe("filterBankNames", () => {
    it("should filter bank names by partial query", () => {
      const result = CommandManager.filterBankNames(
        ["trivia", "history", "science"],
        "tri",
      );
      expect(result).toEqual([{ name: "trivia", value: "trivia" }]);
    });

    it("should return all names when query is null", () => {
      const result = CommandManager.filterBankNames(
        ["trivia", "history"],
        null,
      );
      expect(result).toEqual([
        { name: "trivia", value: "trivia" },
        { name: "history", value: "history" },
      ]);
    });

    it("should return all names when query is undefined", () => {
      const result = CommandManager.filterBankNames(
        ["trivia", "history"],
        undefined,
      );
      expect(result).toEqual([
        { name: "trivia", value: "trivia" },
        { name: "history", value: "history" },
      ]);
    });

    it("should be case-insensitive", () => {
      const result = CommandManager.filterBankNames(
        ["Trivia", "HISTORY"],
        "hist",
      );
      expect(result).toEqual([{ name: "HISTORY", value: "HISTORY" }]);
    });

    it("should limit results to 25", () => {
      const names = Array.from({ length: 30 }, (_, i) => `bank${i}`);
      const result = CommandManager.filterBankNames(names, "bank");
      expect(result).toHaveLength(25);
    });
  });

  describe("registerCommands", () => {
    it("should register all commands", async () => {
      await commandManager.registerDefaultCommands(guildId);

      expect(putSpy).toHaveBeenCalledWith(
        `/applications/${clientId}/guilds/${guildId}/commands`,
        { body: expect.any(Array) },
      );
    });

    it("should register commands with correct structure", async () => {
      const mockCommand = {
        data: () =>
          new SlashCommandBuilder()
            .setName("test")
            .setDescription("A test command"),
        execute: vi.fn(),
        name: "dodgy",
      };

      const mockCommands = [mockCommand];

      commandManager.registerCommand(mockCommand);

      await commandManager.registerCommandsForGuild(guildId);

      expect(putSpy).toHaveBeenCalledWith(
        `/applications/${clientId}/guilds/${guildId}/commands`,
        {
          body: mockCommands.map((cmd) => cmd.data().toJSON()),
        },
      );
    });

    it("should handle invalid command during registration", async () => {
      const consoleErrorSpy = vi.spyOn(console, "error");

      const invalidCommand = {
        name: "invalid",
      };

      commandManager.registerCommand(invalidCommand as any);

      await commandManager.registerCommandsForGuild(guildId);

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        "Invalid command:",
        invalidCommand,
      );
      consoleErrorSpy.mockRestore();
    });

    it("should handle API errors during command registration", async () => {
      const consoleErrorSpy = vi.spyOn(console, "error");
      putSpy.mockRejectedValueOnce(new Error("API error"));

      await commandManager.registerDefaultCommands(guildId);

      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.any(Error));
      consoleErrorSpy.mockRestore();
    });
  });
});
