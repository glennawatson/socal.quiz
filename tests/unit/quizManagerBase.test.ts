import { beforeEach, describe, expect, it, vi } from "vitest";
import { REST } from "@discordjs/rest";
import { QuizManagerBase } from "../../src/handlers/quizManagerBase.js";
import {
  APIChatInputApplicationCommandInteraction,
  APIInteraction,
  APIInteractionResponse,
  ChannelType,
  ComponentType,
  InteractionType,
} from "discord-api-types/v10";
import { createEphemeralResponse } from "../../src/util/interactionHelpers.js";
import { IQuestionStorage } from "../../src/util/IQuestionStorage.interfaces.js";
import { QuizState } from "../../src/handlers/quizState.interfaces.js";
import { Question } from "../../src/question.interfaces.js";
import { GuildQuizConfigStorage } from "../../src/util/guildQuizConfigStorage.js";
import { defaultQuizConfig } from "../../shared/quizConfig.interfaces.js";

class QuizManagerBaseImpl extends QuizManagerBase {
  public async runQuiz(_quiz: QuizState): Promise<void> {}
  public async stopQuiz(_guildId: string, _channelId: string): Promise<void> {}
  public async nextQuizQuestion(_guildId: string, _channelId: string): Promise<void> {}
  public async skipRound(_guildId: string, _channelId: string): Promise<void> {}
  public async answerInteraction(
    _guildId: string,
    _channelId: string,
    _userId: string,
    _selectedAnswerId: string,
  ): Promise<APIInteractionResponse> {
    return createEphemeralResponse("answerInteraction called");
  }

  constructor(rest: REST, quizStorage: IQuestionStorage, configStorage: GuildQuizConfigStorage) {
    super(rest, quizStorage, configStorage);
  }
}

function createQuestion(id: string, text = `Question ${id}?`): Question {
  return {
    questionId: id,
    question: text,
    answers: [
      { answerId: `${id}-a1`, answer: "3" },
      { answerId: `${id}-a2`, answer: "4" },
    ],
    correctAnswerId: `${id}-a1`,
    questionShowTimeMs: 50,
  };
}

describe("QuizManagerBase", () => {
  let quizManagerBase: QuizManagerBaseImpl;
  let restMock: REST;
  let quizStateStorageMock: IQuestionStorage;
  let configStorageMock: GuildQuizConfigStorage;
  const bank = [createQuestion("q1"), createQuestion("q2"), createQuestion("q3")];

  beforeEach(() => {
    restMock = {} as REST;
    quizStateStorageMock = {
      getQuestionBank: vi.fn().mockResolvedValue({ name: "bank1", guildId: "guild123", questions: bank }),
      deleteQuestionBank: vi.fn(),
      getQuestionBankNames: vi.fn(),
      generateQuestion: vi.fn(),
      generateAnswer: vi.fn(),
      upsertQuestionBank: vi.fn(),
    } as unknown as IQuestionStorage;
    configStorageMock = {
      getEffectiveConfig: vi.fn().mockResolvedValue({ ...defaultQuizConfig }),
    } as unknown as GuildQuizConfigStorage;

    quizManagerBase = new QuizManagerBaseImpl(restMock, quizStateStorageMock, configStorageMock);
  });

  const start = (options: Partial<Parameters<QuizManagerBaseImpl["startQuiz"]>[0]> = {}) =>
    quizManagerBase.startQuiz({ guildId: "guild123", channelId: "channel123", bankName: "bank1", ...options });

  describe("startQuiz", () => {
    it("should return an error if question bank name is null", async () => {
      const response = await start({ bankName: null as any });
      expect(response).toEqual(createEphemeralResponse("There is no valid question bank name"));
    });

    it("should return an error if question bank name is empty", async () => {
      const response = await start({ bankName: "" });
      expect(response).toEqual(createEphemeralResponse("There is no valid question bank name"));
    });

    it("should return an error if no questions are found", async () => {
      quizStateStorageMock.getQuestionBank = vi
        .fn()
        .mockResolvedValue({ name: "bank123", guildId: "guild123", questions: [] });
      const response = await start({ bankName: "bank123" });
      expect(response).toEqual(
        createEphemeralResponse("There are no valid questions in the question bank bank123"),
      );
    });

    it("should play the whole bank as one round named after it when no rounds are set up", async () => {
      const spy = vi.spyOn(quizManagerBase, "startQuizInternal");

      await start();

      expect(spy).toHaveBeenCalledWith({
        guildId: "guild123",
        channelId: "channel123",
        rounds: [{ name: "bank1", questions: bank }],
        advanceMode: defaultQuizConfig.advanceMode,
        summaryDurationMs: defaultQuizConfig.summaryDurationMs,
        interQuestionMessages: defaultQuizConfig.interQuestionMessages,
      });
    });

    it("should use the bank's configured rounds", async () => {
      vi.mocked(configStorageMock.getEffectiveConfig).mockResolvedValue({
        ...defaultQuizConfig,
        rounds: [
          { name: "One", questionIds: ["q2"], questionTimeMs: 15000 },
          { name: "Two", questionIds: ["q3", "q1"] },
        ],
      });
      const runQuizSpy = vi.spyOn(quizManagerBase, "runQuiz");

      await start();

      const quiz = runQuizSpy.mock.calls[0]![0];
      expect(quiz.rounds.map((r) => r.name)).toEqual(["One", "Two"]);
      expect(quiz.rounds[0]!.questionTimeMs).toBe(15000);
      expect(quiz.rounds[1]!.questions.map((q) => q.questionId)).toEqual(["q3", "q1"]);
    });

    it("should play only the selected questions as one round", async () => {
      const runQuizSpy = vi.spyOn(quizManagerBase, "runQuiz");

      await start({ questionSelection: "3, 1" });

      const quiz = runQuizSpy.mock.calls[0]![0];
      expect(quiz.rounds).toHaveLength(1);
      expect(quiz.rounds[0]!.questions.map((q) => q.questionId)).toEqual(["q3", "q1"]);
    });

    it("should explain an invalid question selection", async () => {
      const response = await start({ questionSelection: "9" });
      expect(response).toEqual(
        createEphemeralResponse('"9" is outside the bank, which has questions 1 to 3.'),
      );
    });

    it("should ignore a blank question selection", async () => {
      const runQuizSpy = vi.spyOn(quizManagerBase, "runQuiz");

      await start({ questionSelection: "  " });

      expect(runQuizSpy.mock.calls[0]![0].rounds[0]!.questions).toHaveLength(3);
    });

    it("should explain a round that does not exist", async () => {
      const response = await start({ round: 2 });
      expect(response).toEqual(createEphemeralResponse("Round 2 does not exist; this bank has 1."));
    });

    it("should let the command's mode override the configured mode", async () => {
      const runQuizSpy = vi.spyOn(quizManagerBase, "runQuiz");

      await start({ advanceMode: "manual" });

      expect(runQuizSpy.mock.calls[0]![0].advanceMode).toBe("manual");
    });
  });

  describe("startQuizInternal", () => {
    const settings = (rounds: { name: string; questions: Question[] }[]) => ({
      guildId: "guild123",
      channelId: "channel123",
      rounds,
    });

    it("should return an error if there are no valid questions", async () => {
      const response = await quizManagerBase.startQuizInternal(settings([]));
      expect(response).toEqual(createEphemeralResponse("There are no valid questions"));
    });

    it("should return an error if there are invalid questions", async () => {
      const response = await quizManagerBase.startQuizInternal(
        settings([{ name: "Bank", questions: [createQuestion("q1", " ")] }]),
      );
      expect(response).toEqual(createEphemeralResponse("There are invalid questions with IDs: q1"));
    });

    it("should stop any quiz in the channel and run a new one with fresh scores", async () => {
      const stopQuizSpy = vi.spyOn(quizManagerBase, "stopQuiz");
      const runQuizSpy = vi.spyOn(quizManagerBase, "runQuiz");
      const rounds = [{ name: "Bank", questions: [createQuestion("q1")] }];

      const response = await quizManagerBase.startQuizInternal(settings(rounds));

      expect(stopQuizSpy).toHaveBeenCalledWith("guild123", "channel123");
      expect(runQuizSpy).toHaveBeenCalledWith({
        guildId: "guild123",
        channelId: "channel123",
        rounds,
        roundIndex: 0,
        currentQuestionId: undefined,
        roundScores: {},
        totalScores: {},
        answeredUsersForQuestion: [],
        correctUsersForQuestion: [],
        advanceMode: "auto",
        summaryDurationMs: 5000,
        interQuestionMessages: [],
      });
      expect(response).toEqual(
        createEphemeralResponse("Quiz started with 1 round and 1 question in automatic mode."),
      );
    });

    it("should describe a manual multi-round quiz", async () => {
      const response = await quizManagerBase.startQuizInternal({
        ...settings([
          { name: "A", questions: [createQuestion("q1"), createQuestion("q2")] },
          { name: "B", questions: [createQuestion("q3")] },
        ]),
        advanceMode: "manual",
      });

      expect(response).toEqual(
        createEphemeralResponse(
          "Quiz started with 2 rounds and 3 questions in manual mode: use /next_question to move on.",
        ),
      );
    });
  });

  describe("handleAnswerInteraction", () => {
    it("should return an error if interaction ID is missing", async () => {
      const interaction: APIInteraction = {
        type: InteractionType.MessageComponent,
        guild_id: "guild123",
        channel: { id: "channel123", type: 0 },
        channel_id: "channel123",
        id: "interaction1",
        application_id: "app123",
        token: "token123",
        version: 1,
        data: {
          id: "data1",
          type: 1,
          name: "name1",
          custom_id: "quiz__answer123",
        },
        member: { user: { id: "user123", username: "user", discriminator: "0001" } },
      } as any;

      const response =
        await quizManagerBase.handleAnswerInteraction(interaction);
      expect(response).toEqual(
        createEphemeralResponse("Could not find a valid interaction id"),
      );
    });

    it("should return an error if interaction type is invalid", async () => {
      const interaction: APIInteraction = {
        type: InteractionType.ApplicationCommand,
        guild_id: "guild123",
        channel: { id: "channel123", type: 0 },
        channel_id: "channel123",
        id: "interaction1",
        application_id: "app123",
        token: "token123",
        version: 1,
        data: { id: "data1", type: 1, name: "name1" },
      } as any;

      const response =
        await quizManagerBase.handleAnswerInteraction(interaction);
      expect(response).toEqual(
        createEphemeralResponse("Invalid interaction type."),
      );
    });

    it("should return an error if guild_id is missing", async () => {
      const interaction: APIInteraction = {
        type: InteractionType.MessageComponent,
        guild_id: undefined,
        channel: { id: "channel123", type: 0 },
        channel_id: "channel123",
        id: "interaction1",
        application_id: "app123",
        token: "token123",
        version: 1,
        data: { id: "data1", type: 1, name: "name1" },
      } as any;

      const response =
        await quizManagerBase.handleAnswerInteraction(interaction);
      expect(response).toEqual(
        createEphemeralResponse("Must have a valid guild id."),
      );
    });

    it("should return an error if channel id is missing", async () => {
      const interaction: APIInteraction = {
        type: InteractionType.MessageComponent,
        guild_id: "guild123",
        channel: { id: undefined, type: 0 },
        channel_id: undefined,
        id: "interaction1",
        application_id: "app123",
        token: "token123",
        version: 1,
        data: { id: "data1", type: 1, name: "name1" },
      } as any;

      const response =
        await quizManagerBase.handleAnswerInteraction(interaction);
      expect(response).toEqual(
        createEphemeralResponse("Must have a valid channel"),
      );
    });

    it("should return an error if interaction ID is missing", async () => {
      const interaction: APIInteraction = {
        app_permissions: "",
        authorizing_integration_owners: {},
        entitlements: [],
        locale: "en-US",
        type: InteractionType.MessageComponent,
        guild_id: "guild123",
        channel: { id: "channel123", type: ChannelType.GuildVoice },
        channel_id: "channel123",
        id: "interaction1",
        application_id: "app123",
        token: "token123",
        version: 1,
        data: { component_type: ComponentType.Button, custom_id: "_" },
      } as any as APIInteraction;

      const response =
        await quizManagerBase.handleAnswerInteraction(interaction);
      expect(response).toEqual(
        createEphemeralResponse("Could not find a valid answer response"),
      );
    });

    it("should return an error if selected answer ID is missing", async () => {
      const interaction: APIChatInputApplicationCommandInteraction = {
        type: InteractionType.MessageComponent,
        guild_id: "guild123",
        channel: { id: "channel123", type: 0 },
        channel_id: "channel123",
        id: "interaction1",
        application_id: "app123",
        token: "token123",
        version: 1,
        data: {
          id: "data1",
          type: 1,
          name: "name1",
          component_type: ComponentType.Button,
          custom_id: "quiz_",
        },
      } as any as APIChatInputApplicationCommandInteraction;

      const response =
        await quizManagerBase.handleAnswerInteraction(interaction);
      expect(response).toEqual(
        createEphemeralResponse("Could not find a valid answer response"),
      );
    });

    it("should return an error if user ID is missing", async () => {
      const interaction: APIChatInputApplicationCommandInteraction = {
        type: InteractionType.MessageComponent,
        guild_id: "guild123",
        channel: { id: "channel123", type: 0 },
        channel_id: "channel123",
        id: "interaction1",
        application_id: "app123",
        token: "token123",
        version: 1,
        data: {
          id: "data1",
          type: 1,
          name: "name1",
          component_type: ComponentType.Button,
          custom_id: "quiz_123_answer123",
        },
        member: undefined,
      } as any as APIChatInputApplicationCommandInteraction;

      const response =
        await quizManagerBase.handleAnswerInteraction(interaction);
      expect(response).toEqual(
        createEphemeralResponse("Could not find a valid user id"),
      );
    });

    it("should call answerInteraction with correct parameters", async () => {
      const interaction: APIChatInputApplicationCommandInteraction = {
        type: InteractionType.MessageComponent,
        guild_id: "guild123",
        channel: { id: "channel123", type: 0 },
        channel_id: "channel123",
        id: "interaction1",
        application_id: "app123",
        token: "token123",
        version: 1,
        data: {
          id: "data1",
          type: 1,
          name: "name1",
          custom_id: "quiz_123_answer123",
        },
        member: { user: { id: "user123", username: "user", discriminator: "0001" } },
      } as any;

      const answerInteractionSpy = vi.spyOn(
        quizManagerBase,
        "answerInteraction",
      );

      await quizManagerBase.handleAnswerInteraction(interaction);

      expect(answerInteractionSpy).toHaveBeenCalledWith(
        "guild123",
        "channel123",
        "user123",
        "answer123",
      );
    });
  });
});
