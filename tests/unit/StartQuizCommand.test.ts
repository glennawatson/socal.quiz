import { beforeEach, describe, expect, it, vi } from "vitest";
import { StartQuizCommand } from "../../src/handlers/actions/startQuizCommand.ts";
import {
  createEphemeralResponse,
  generateErrorResponse,
  generateOptionMissingErrorResponse,
} from "../../src/util/interactionHelpers.ts";
import {
  type APIChatInputApplicationCommandInteraction,
  ApplicationCommandOptionType,
  ApplicationCommandType,
  ChannelType,
  GuildMemberFlags,
  Locale,
} from "discord-api-types/v10";
import { QuizManagerFactoryManager } from "../../src/handlers/quizManagerFactoryManager.ts";
import { MockQuizManager } from "./mocks/mockQuizManager.ts";

describe("StartQuizCommand", () => {
  let startQuizCommand: StartQuizCommand;
  let quizFactoryManager: QuizManagerFactoryManager;
  let quizManager: MockQuizManager;

  beforeEach(() => {
    vi.clearAllMocks();
    quizManager = new MockQuizManager();
    quizFactoryManager = new QuizManagerFactoryManager(() => quizManager);
    startQuizCommand = new StartQuizCommand(quizFactoryManager);
  });

  describe("data", () => {
    it("should return the correct command data", () => {
      const commandData = startQuizCommand.data();
      expect(commandData.name).toBe("start_quiz");
    });
  });

  describe("execute", () => {
    it("should start the quiz and return a confirmation message", async () => {
      const quizManagerMock = {
        startQuiz: vi
          .fn()
          .mockResolvedValue(createEphemeralResponse("Quiz started")),
      };

      quizFactoryManager.getQuizManager = vi
        .fn()
        .mockResolvedValue(quizManagerMock);

      const interaction: APIChatInputApplicationCommandInteraction =
        generateBankOptions("123", "sampleBank");

      const response = await startQuizCommand.execute(interaction);

      expect(quizManagerMock.startQuiz).toHaveBeenCalledWith({
        guildId: "123",
        channelId: "channel-id",
        bankName: "sampleBank",
        advanceMode: undefined,
        questionSelection: undefined,
        round: undefined,
      });
      expect(response).toEqual(createEphemeralResponse("Quiz started"));
    });

    it("should pass the mode, question selection and round to the quiz", async () => {
      const quizManagerMock = {
        startQuiz: vi.fn().mockResolvedValue(createEphemeralResponse("Quiz started")),
      };
      quizFactoryManager.getQuizManager = vi.fn().mockResolvedValue(quizManagerMock);
      const interaction = generateBankOptions("123", "sampleBank");
      interaction.data.options!.push(
        { name: "mode", type: ApplicationCommandOptionType.String, value: "manual" },
        { name: "questions", type: ApplicationCommandOptionType.String, value: "1-3" },
        { name: "round", type: ApplicationCommandOptionType.Integer, value: 2 },
      );

      await startQuizCommand.execute(interaction);

      expect(quizManagerMock.startQuiz).toHaveBeenCalledWith(
        expect.objectContaining({ advanceMode: "manual", questionSelection: "1-3", round: 2 }),
      );
    });

    it("should ignore an unknown mode", async () => {
      const quizManagerMock = {
        startQuiz: vi.fn().mockResolvedValue(createEphemeralResponse("Quiz started")),
      };
      quizFactoryManager.getQuizManager = vi.fn().mockResolvedValue(quizManagerMock);
      const interaction = generateBankOptions("123", "sampleBank");
      interaction.data.options!.push({ name: "mode", type: ApplicationCommandOptionType.String, value: "fast" });

      await startQuizCommand.execute(interaction);

      expect(quizManagerMock.startQuiz).toHaveBeenCalledWith(expect.objectContaining({ advanceMode: undefined }));
    });

    it("should return an error if the guild id or bank name is missing", async () => {
      const response = await startQuizCommand.execute(
        generateBankOptions("", ""),
      );

      expect(response).toEqual(generateOptionMissingErrorResponse("guild_id"));

      const response2 = await startQuizCommand.execute(
        generateBankOptions("123", ""),
      );

      expect(response2).toEqual(generateOptionMissingErrorResponse("bankname"));
    });

    it("should return a generic error response if an exception occurs", async () => {
      const quizManagerMock = {
        startQuiz: vi.fn().mockRejectedValue(new Error("Some error")),
      };

      quizFactoryManager.getQuizManager = vi
        .fn()
        .mockResolvedValue(quizManagerMock);

      const interaction: APIChatInputApplicationCommandInteraction =
        generateBankOptions("123", "sampleBank");

      const response = await startQuizCommand.execute(interaction);

      expect(response).toEqual(generateErrorResponse(new Error("Some error")));
    });
  });
});

// Helper function to generate interaction options
function generateBankOptions(
  userId: string,
  bankName: string,
): APIChatInputApplicationCommandInteraction {
  return {
    app_permissions: "",
    authorizing_integration_owners: {},
    channel: { id: "channel-id", type: ChannelType.GuildVoice },
    entitlements: [],
    locale: Locale.EnglishUS,
    attachment_size_limit: 8388608,
    version: 1,
    type: 2,
    data: {
      id: "command-id",
      name: "start_quiz",
      options: [
        {
          name: "bankname",
          type: ApplicationCommandOptionType.String,
          value: bankName,
        },
      ],
      resolved: {},
      type: ApplicationCommandType.ChatInput,
    },
    guild_id: userId,
    channel_id: "channel-id",
    member: {
      user: {
        id: userId,
        username: "username",
        discriminator: "0001",
        avatar: "avatar-hash",
        global_name: userId,
      },
      roles: [],
      premium_since: null,
      permissions: "0",
      pending: false,
      mute: false,
      deaf: false,
      joined_at: "",
      flags: GuildMemberFlags.CompletedOnboarding,
    },
    token: "interaction-token",
    id: "interaction-id",
    application_id: "application-id",
  };
}
