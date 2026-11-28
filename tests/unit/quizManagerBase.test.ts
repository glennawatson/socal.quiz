import { beforeEach, describe, expect, it, vi } from "vitest";
import { REST } from "@discordjs/rest";
import { QuizManagerBase } from "../../src/handlers/quizManagerBase.ts";
import {
  type APIInteraction,
  ComponentType,
  InteractionResponseType,
  InteractionType,
  MessageFlags,
} from "discord-api-types/v10";
import { createEphemeralResponse } from "../../src/util/interactionHelpers.ts";
import { type IQuestionStorage } from "../../src/util/IQuestionStorage.interfaces.ts";
import { type QuizState } from "../../src/handlers/quizState.interfaces.ts";
import { type Question } from "../../src/question.interfaces.ts";
import { GuildQuizConfigStorage } from "../../src/util/guildQuizConfigStorage.ts";
import { defaultQuizConfig } from "../../shared/quizConfig.interfaces.ts";
import { Temporal } from "temporal-polyfill";
import { quizStarted } from "../../src/handlers/quizManagerBase.ts";
import type { AnswerEvent } from "../../src/handlers/answerEvent.interfaces.ts";
import type { LiveStatus } from "../../src/handlers/quizProgress.ts";

class QuizManagerBaseImpl extends QuizManagerBase {
  public raised: AnswerEvent[] = [];
  public live: LiveStatus | undefined;
  public running = true;

  public async runQuiz(_quiz: QuizState): Promise<void> {}
  public async stopQuiz(_guildId: string, _channelId: string): Promise<void> {}
  public runningQuiz = false;
  public async isQuizRunning(_guildId: string, _channelId: string): Promise<boolean> {
    return this.runningQuiz;
  }
  public async nextQuizQuestion(_guildId: string, _channelId: string): Promise<void> {}
  public async skipRound(_guildId: string, _channelId: string): Promise<void> {}
  public async extendTime(_guildId: string, _channelId: string, _seconds: number): Promise<void> {}
  public async pauseQuiz(_guildId: string, _channelId: string): Promise<void> {}
  public async resumeQuiz(_guildId: string, _channelId: string): Promise<void> {}
  public async raiseAnswer(_guildId: string, _channelId: string, event: AnswerEvent): Promise<boolean> {
    this.raised.push(event);
    return this.running;
  }
  public async getLiveStatus(_guildId: string, _channelId: string): Promise<LiveStatus | undefined> {
    return this.live;
  }
  public async correctPlayer(): Promise<boolean> {
    return this.running;
  }

  constructor(rest: REST, quizStorage: IQuestionStorage, configStorage: GuildQuizConfigStorage) {
    super(rest, quizStorage, configStorage);
  }
}

function createQuestion(id: string, text = `Question ${id}?`, tags?: string[]): Question {
  return {
    questionId: id,
    question: text,
    answers: [
      { answerId: `${id}-a1`, answer: "3" },
      { answerId: `${id}-a2`, answer: "4" },
    ],
    correctAnswerId: `${id}-a1`,
    questionShowTimeMs: 50,
    ...(tags ? { tags } : {}),
  };
}

function liveStatus(overrides: Partial<LiveStatus> = {}): LiveStatus {
  return {
    phase: "question",
    bankName: "bank1",
    channelId: "channel123",
    roundIndex: 0,
    roundCount: 1,
    roundName: "bank1",
    questionNumber: 1,
    questionCount: 3,
    questionId: "q1",
    question: "What is it?",
    type: "choice",
    answers: [
      { answerId: "a1", letter: "A", text: "One" },
      { answerId: "a2", letter: "B", text: "Two" },
      { answerId: "a3", letter: "C", text: "Three" },
      { answerId: "a4", letter: "D", text: "Four" },
    ],
    fiftyFiftyAnswerIds: ["a2", "a4"],
    answered: 0,
    players: 0,
    stillIn: 0,
    leaders: [],
    ...overrides,
  };
}

function button(customId: string, overrides: Record<string, unknown> = {}): APIInteraction {
  return {
    type: InteractionType.MessageComponent,
    guild_id: "guild123",
    guild_locale: "en-US",
    locale: "en-GB",
    channel: { id: "channel123", type: 0 },
    id: "interaction1",
    application_id: "app123",
    token: "token123",
    version: 1,
    data: { component_type: ComponentType.Button, custom_id: customId },
    member: { user: { id: "user123" }, roles: ["role1"] },
    ...overrides,
  } as unknown as APIInteraction;
}

describe("QuizManagerBase", () => {
  let quizManagerBase: QuizManagerBaseImpl;
  let quizStateStorageMock: IQuestionStorage;
  let configStorageMock: GuildQuizConfigStorage;
  const bank = [createQuestion("q1", undefined, ["Science"]), createQuestion("q2"), createQuestion("q3", undefined, ["science"])];

  beforeEach(() => {
    quizStateStorageMock = {
      getQuestionBank: vi.fn().mockResolvedValue({ name: "bank1", guildId: "guild123", questions: bank }),
    } as unknown as IQuestionStorage;
    configStorageMock = {
      getEffectiveConfig: vi.fn().mockResolvedValue({ ...defaultQuizConfig }),
    } as unknown as GuildQuizConfigStorage;

    quizManagerBase = new QuizManagerBaseImpl({} as REST, quizStateStorageMock, configStorageMock);
  });

  const start = (options: Partial<Parameters<QuizManagerBaseImpl["startQuiz"]>[0]> = {}) =>
    quizManagerBase.startQuiz({ guildId: "guild123", channelId: "channel123", bankName: "bank1", ...options });

  const startedQuiz = (spy: ReturnType<typeof vi.spyOn>): QuizState => spy.mock.calls[0]![0] as QuizState;

  describe("startQuiz", () => {
    it("should return an error if question bank name is empty", async () => {
      expect(await start({ bankName: "" })).toEqual(createEphemeralResponse("There is no valid question bank name"));
    });

    it("should return an error if no questions are found", async () => {
      quizStateStorageMock.getQuestionBank = vi.fn().mockResolvedValue({ name: "bank123", guildId: "guild123", questions: [] });
      expect(await start({ bankName: "bank123" })).toEqual(
        createEphemeralResponse("There are no valid questions in the question bank bank123"),
      );
    });

    it("plays the whole bank as one round with the configured rules, keeping nothing spare", async () => {
      const spy = vi.spyOn(quizManagerBase, "startQuizInternal");

      await start({ locale: "es-ES" });

      expect(spy).toHaveBeenCalledWith({
        guildId: "guild123",
        channelId: "channel123",
        bankName: "bank1",
        rounds: [{ name: "bank1", questions: bank }],
        spareQuestions: [],
        displayOrders: {},
        advanceMode: defaultQuizConfig.advanceMode,
        summaryDurationMs: defaultQuizConfig.summaryDurationMs,
        interQuestionMessages: defaultQuizConfig.interQuestionMessages,
        rules: defaultQuizConfig.scoring,
        format: "classic",
        teamRoleIds: [],
        locale: "es",
      });
    });

    it("prefers the guild's language over the server's", async () => {
      vi.mocked(configStorageMock.getEffectiveConfig).mockResolvedValue({ ...defaultQuizConfig, locale: "de" });
      const runQuizSpy = vi.spyOn(quizManagerBase, "runQuiz");
      await start({ locale: "fr" });
      expect(startedQuiz(runQuizSpy).locale).toBe("de");
    });

    it("should use the bank's configured rounds", async () => {
      vi.mocked(configStorageMock.getEffectiveConfig).mockResolvedValue({
        ...defaultQuizConfig,
        rounds: [
          { name: "One", questionIds: ["q2"], questionTimeMs: 15000, pointsMultiplier: 2 },
          { name: "Two", questionIds: ["q3"] },
        ],
      });
      const runQuizSpy = vi.spyOn(quizManagerBase, "runQuiz");

      await start();

      const quiz = startedQuiz(runQuizSpy);
      expect(quiz.rounds.map((r) => r.name)).toEqual(["One", "Two"]);
      expect(quiz.rounds[0]!.questionTimeMs).toBe(15000);
      expect(quiz.rounds[0]!.pointsMultiplier).toBe(2);
      expect(quiz.spareQuestions.map((q) => q.questionId)).toEqual(["q1"]);
    });

    it("should play only the selected questions as one round", async () => {
      const runQuizSpy = vi.spyOn(quizManagerBase, "runQuiz");
      await start({ questionSelection: "3, 1" });
      expect(startedQuiz(runQuizSpy).rounds[0]!.questions.map((q) => q.questionId)).toEqual(["q3", "q1"]);
    });

    it("plays only questions with a tag, ignoring case", async () => {
      const runQuizSpy = vi.spyOn(quizManagerBase, "runQuiz");
      await start({ tag: "SCIENCE" });
      expect(startedQuiz(runQuizSpy).rounds[0]!.questions.map((q) => q.questionId)).toEqual(["q1", "q3"]);
    });

    it("plays a random number of questions", async () => {
      const runQuizSpy = vi.spyOn(quizManagerBase, "runQuiz");
      await start({ randomCount: 2 });
      expect(startedQuiz(runQuizSpy).rounds[0]!.questions).toHaveLength(2);
    });

    it("should explain an invalid question selection", async () => {
      expect(await start({ questionSelection: "9" })).toEqual(
        createEphemeralResponse('"9" is outside the bank, which has questions 1 to 3.'),
      );
    });

    it("should explain a round that does not exist", async () => {
      expect(await start({ round: 2 })).toEqual(createEphemeralResponse("Round 2 does not exist; this bank has 1."));
    });

    it("should let the command's mode override the configured mode", async () => {
      const runQuizSpy = vi.spyOn(quizManagerBase, "runQuiz");
      await start({ advanceMode: "manual" });
      expect(startedQuiz(runQuizSpy).advanceMode).toBe("manual");
    });
  });

  describe("startQuizInternal", () => {
    const settings = (rounds: { name: string; questions: Question[] }[]) => ({
      guildId: "guild123",
      channelId: "channel123",
      rounds,
    });

    it("should return an error if there are no valid questions", async () => {
      expect(await quizManagerBase.startQuizInternal(settings([]))).toEqual(
        createEphemeralResponse("There are no valid questions"),
      );
    });

    it("should return an error if there are invalid questions", async () => {
      const response = await quizManagerBase.startQuizInternal(settings([{ name: "Bank", questions: [createQuestion("q1", " ")] }]));
      expect(response).toEqual(createEphemeralResponse("There are invalid questions with IDs: q1"));
    });

    it("refuses to start over a game already running in the channel", async () => {
      quizManagerBase.runningQuiz = true;
      const stopQuizSpy = vi.spyOn(quizManagerBase, "stopQuiz");
      const runQuizSpy = vi.spyOn(quizManagerBase, "runQuiz");

      const response = await quizManagerBase.startQuizInternal(settings([{ name: "Bank", questions: [createQuestion("q1")] }]));

      expect(response).toEqual(createEphemeralResponse("A quiz is already running in this channel. Stop it with /stop_quiz first."));
      expect(quizStarted(response)).toBe(false);
      expect(stopQuizSpy).not.toHaveBeenCalled();
      expect(runQuizSpy).not.toHaveBeenCalled();
    });

    it("tells a successful start from a refused one", () => {
      expect(quizStarted(createEphemeralResponse("Quiz started with 1 round"))).toBe(true);
      expect(quizStarted(createEphemeralResponse("No questions"))).toBe(false);
      expect(quizStarted({ type: 5 } as never)).toBe(false);
      expect(quizStarted({ type: 4, data: {} } as never)).toBe(false);
    });

    it("should run a new quiz with fresh scores", async () => {
      const runQuizSpy = vi.spyOn(quizManagerBase, "runQuiz");
      const rounds = [{ name: "Bank", questions: [createQuestion("q1")] }];

      const response = await quizManagerBase.startQuizInternal(settings(rounds));

      const quiz = startedQuiz(runQuizSpy);
      expect(quiz).toMatchObject({
        guildId: "guild123",
        channelId: "channel123",
        rounds,
        roundIndex: 0,
        roundScores: {},
        totalScores: {},
        answers: [],
        players: [],
        advanceMode: "auto",
        format: "classic",
        locale: "en",
        rules: defaultQuizConfig.scoring,
      });
      expect(Date.parse(quiz.startedAt)).not.toBeNaN();
      expect(response).toEqual(createEphemeralResponse("Quiz started with 1 round and 1 question in automatic mode."));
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
        createEphemeralResponse("Quiz started with 2 rounds and 3 questions in manual mode: use /next_question to move on."),
      );
    });
  });

  describe("handlePlayerInteraction", () => {
    // Answers are only passed on while their question is open.
    beforeEach(() => {
      quizManagerBase.live = liveStatus();
    });

    it("tells a player whose answer came after the question closed, or after the game ended", async () => {
      quizManagerBase.live = liveStatus({ phase: "between" });
      expect(await quizManagerBase.handlePlayerInteraction(button("answer_q1_a1"))).toEqual(
        createEphemeralResponse("There's no question open right now."),
      );
      quizManagerBase.live = liveStatus({ questionId: "q2" });
      expect(await quizManagerBase.handlePlayerInteraction(button("answer_q1_a1"))).toEqual(
        createEphemeralResponse("There's no question open right now."),
      );
      quizManagerBase.live = undefined;
      expect(await quizManagerBase.handlePlayerInteraction(button("answer_q1_a1"))).toEqual(
        createEphemeralResponse("There's no question open right now."),
      );
      expect(quizManagerBase.raised).toHaveLength(0);
    });

    it("times an answer from when the player pressed, read from the interaction's ID", async () => {
      // A snowflake's top bits count milliseconds from the start of 2015.
      const pressedAt = Temporal.Instant.from("2026-11-28T12:00:00Z").epochMilliseconds;
      const id = ((BigInt(pressedAt) - 1_420_070_400_000n) << 22n).toString();
      await quizManagerBase.handlePlayerInteraction(button("answer_q1_a1", { id }));
      expect(quizManagerBase.raised[0]!.answeredAtMs).toBe(pressedAt);
    });

    it("needs a server channel and member", async () => {
      expect(await quizManagerBase.handlePlayerInteraction(button("answer_q1_a1", { guild_id: undefined }))).toEqual(
        createEphemeralResponse("This only works in a server channel."),
      );
    });

    it("rejects other interaction types", async () => {
      const response = await quizManagerBase.handlePlayerInteraction(
        button("x", { type: InteractionType.ApplicationCommand }),
      );
      expect(response).toEqual(createEphemeralResponse("Invalid interaction type."));
    });

    it("passes an answer with the player's roles and token, and confirms privately", async () => {
      const response = await quizManagerBase.handlePlayerInteraction(button("answer_q1_a1"));

      expect(quizManagerBase.raised).toEqual([
        {
          userId: "user123",
          roles: ["role1"],
          token: "token123",
          applicationId: "app123",
          kind: "answer",
          questionId: "q1",
          selectedAnswerId: "a1",
          boosted: false,
        },
      ]);
      expect(response).toEqual(
        createEphemeralResponse("Your answer is locked in. Your first answer to each question is the one that counts."),
      );
    });

    it("marks a wager and replies in the player's language", async () => {
      const response = await quizManagerBase.handlePlayerInteraction(button("answer_q1_a1_b", { locale: "es-ES" }));
      expect(quizManagerBase.raised[0]!.boosted).toBe(true);
      expect(response).toEqual(
        createEphemeralResponse("🔥 ¡Apuesta hecha! Tu respuesta está registrada. Solo cuenta tu primera respuesta a cada pregunta."),
      );
    });

    it("says so when no quiz received the answer", async () => {
      quizManagerBase.running = false;
      expect(await quizManagerBase.handlePlayerInteraction(button("answer_q1_a1"))).toEqual(
        createEphemeralResponse("There's no question open right now."),
      );
    });

    it("rejects an unknown button", async () => {
      expect(await quizManagerBase.handlePlayerInteraction(button("_"))).toEqual(
        createEphemeralResponse("Could not find a valid answer response"),
      );
    });

    it("opens the typed-answer form for the open question", async () => {
      quizManagerBase.live = liveStatus({ type: "number" });
      const response = await quizManagerBase.handlePlayerInteraction(button("answertext_q1_b"));

      expect(response.type).toBe(InteractionResponseType.Modal);
      const data = (response as { data: { custom_id: string; title: string; components: unknown[] } }).data;
      expect(data.custom_id).toBe("answermodal_q1_b");
      expect(data.title).toBe("🔥 Your answer");
      expect(JSON.stringify(data.components)).toContain("Your number");
    });

    it("does not open the form for a question that has closed", async () => {
      quizManagerBase.live = liveStatus({ questionId: "q2" });
      expect(await quizManagerBase.handlePlayerInteraction(button("answertext_q1"))).toEqual(
        createEphemeralResponse("There's no question open right now."),
      );
    });

    it("passes a typed answer from the form", async () => {
      const modal = {
        type: InteractionType.ModalSubmit,
        guild_id: "guild123",
        channel: { id: "channel123", type: 0 },
        application_id: "app123",
        token: "token123",
        member: { user: { id: "user123" }, roles: [] },
        data: {
          custom_id: "answermodal_q1",
          components: [
            { type: ComponentType.Label, component: { type: ComponentType.TextInput, custom_id: "answer", value: "Paris" } },
          ],
        },
      } as unknown as APIInteraction;

      await quizManagerBase.handlePlayerInteraction(modal);

      expect(quizManagerBase.raised[0]).toMatchObject({ kind: "answer", questionId: "q1", text: "Paris", boosted: false });
    });

    it("gives the written hint and records it", async () => {
      quizManagerBase.live = liveStatus({ hint: "It's in France" });
      const response = await quizManagerBase.handlePlayerInteraction(button("hint_q1"));

      expect(response).toEqual(
        createEphemeralResponse("💡 Hint: It's in France. Using a hint halves your points for this question."),
      );
      expect(quizManagerBase.raised[0]).toMatchObject({ kind: "hint", questionId: "q1", userId: "user123" });
    });

    it("gives a 50:50 that names two wrong answers by their letters", async () => {
      quizManagerBase.live = liveStatus();
      const response = await quizManagerBase.handlePlayerInteraction(button("hint_q1"));
      expect(response).toEqual(
        createEphemeralResponse("💡 50:50: it's not B or D. Using a hint halves your points for this question."),
      );
    });

    it("says when there is no hint", async () => {
      quizManagerBase.live = liveStatus({ fiftyFiftyAnswerIds: [] });
      const response = await quizManagerBase.handlePlayerInteraction(button("hint_q1"));
      expect(response).toEqual(createEphemeralResponse("There's no hint for this question."));
      expect(quizManagerBase.raised).toHaveLength(0);
    });

    it("has no 50:50 without two answers to rule out, and no hint for a closed question", async () => {
      for (const live of [
        liveStatus({ fiftyFiftyAnswerIds: undefined }),
        liveStatus({ answers: undefined }),
        liveStatus({ fiftyFiftyAnswerIds: ["a2"] }),
      ]) {
        quizManagerBase.live = live;
        expect(await quizManagerBase.handlePlayerInteraction(button("hint_q1"))).toEqual(
          createEphemeralResponse("There's no hint for this question."),
        );
      }
      quizManagerBase.live = liveStatus({ questionId: "q2" });
      expect(await quizManagerBase.handlePlayerInteraction(button("hint_q1"))).toEqual(
        createEphemeralResponse("There's no question open right now."),
      );
      expect(quizManagerBase.raised).toHaveLength(0);
    });

    it("words the answer form for each question type, without a wager", async () => {
      for (const [type, label] of [
        ["order", '"label":"Letters in order"'],
        ["typed", '"label":"Answer"'],
      ] as const) {
        quizManagerBase.live = liveStatus({ type });
        const response = await quizManagerBase.handlePlayerInteraction(button("answertext_q1"));
        const data = (response as { data: { custom_id: string; title: string; components: unknown[] } }).data;
        expect(data.custom_id).toBe("answermodal_q1");
        expect(data.title).toBe("Your answer");
        expect(JSON.stringify(data.components)).toContain(label);
      }
    });

    it("passes an empty answer when the form comes back without one", async () => {
      const modal = {
        type: InteractionType.ModalSubmit,
        guild_id: "guild123",
        channel: { id: "channel123", type: 0 },
        member: { user: { id: "user123" }, roles: [] },
        data: { custom_id: "answermodal_q1_b", components: [] },
      } as unknown as APIInteraction;

      await quizManagerBase.handlePlayerInteraction(modal);

      expect(quizManagerBase.raised[0]).toMatchObject({ kind: "answer", questionId: "q1", text: "", boosted: true });
    });

    it("keeps replies private", async () => {
      const response = await quizManagerBase.handlePlayerInteraction(button("answer_q1_a1"));
      expect((response as { data: { flags: number } }).data.flags).toBe(MessageFlags.Ephemeral);
    });
  });
});
