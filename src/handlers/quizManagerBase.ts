import { REST } from "@discordjs/rest";
import type { IQuestionStorage } from "../util/IQuestionStorage.interfaces.js";
import type { QuizRound, QuizState } from "./quizState.interfaces.js";
import {
  type APIInteraction,
  type APIInteractionResponse,
  InteractionType,
} from "discord-api-types/v10";
import { createEphemeralResponse, isNullOrWhitespace } from "../util/interactionHelpers.js";
import type { GuildQuizConfigStorage } from "../util/guildQuizConfigStorage.js";
import {
  type InterQuestionMessage,
  QuizAdvanceMode,
} from "../quizConfig.interfaces.js";
import { buildRounds, parseQuestionSelection } from "./quizRounds.js";

/** What the quizmaster asked for when starting a quiz. */
export interface StartQuizOptions {
  /** The guild to run the quiz in. */
  guildId: string;
  /** The channel to run the quiz in. */
  channelId: string;
  /** The question bank to play. */
  bankName: string;
  /** Overrides the configured advance mode. */
  advanceMode?: QuizAdvanceMode | undefined;
  /** 1-based question numbers and ranges to play as one round, such as "1,3,5-7". */
  questionSelection?: string | undefined;
  /** A single 1-based round number to play. */
  round?: number | undefined;
}

/** The settings a quiz runs with once its rounds are worked out. */
export interface QuizRunSettings {
  /** The guild to run the quiz in. */
  guildId: string;
  /** The channel to run the quiz in. */
  channelId: string;
  /** The rounds to play. */
  rounds: QuizRound[];
  /** Whether the quiz moves on by itself or waits for the quizmaster. */
  advanceMode?: QuizAdvanceMode | undefined;
  /** Milliseconds to show each answer summary before moving on in auto mode. */
  summaryDurationMs?: number | undefined;
  /** Messages posted between questions. */
  interQuestionMessages?: InterQuestionMessage[] | undefined;
}

/**
 * Abstract base class for managing quizzes.
 *
 * Provides shared logic for starting quizzes and reading answer interactions.
 * Concrete subclasses (e.g. {@link DurableQuizManager}) implement how a quiz runs.
 */
export abstract class QuizManagerBase {
  /** The Discord REST client used to call the Discord API. */
  protected readonly rest: REST;
  /** Storage interface for retrieving question banks and questions. */
  protected readonly quizStateStorage: IQuestionStorage;
  /** Storage interface for retrieving guild-scoped quiz configuration. */
  protected readonly configStorage: GuildQuizConfigStorage;

  /**
   * @param rest - The REST client for Discord API.
   * @param quizStateStorage - Storage interface for quiz questions.
   * @param configStorage - Storage interface for guild quiz configuration.
   */
  protected constructor(
    rest: REST,
    quizStateStorage: IQuestionStorage,
    configStorage: GuildQuizConfigStorage,
  ) {
    this.rest = rest;
    this.quizStateStorage = quizStateStorage;
    this.configStorage = configStorage;
  }

  /**
   * Runs the quiz.
   *
   * @param quiz - The state of the quiz to run.
   * @returns A promise that resolves once the quiz has started.
   */
  public abstract runQuiz(quiz: QuizState): Promise<void>;

  /**
   * Stops the quiz in the specified guild and channel.
   *
   * @param guildId - The ID of the guild.
   * @param channelId - The ID of the channel.
   * @returns A promise that resolves when the quiz is stopped.
   */
  public abstract stopQuiz(guildId: string, channelId: string): Promise<void>;

  /**
   * Skips the current question, or ends the pause between questions or rounds.
   *
   * @param guildId - The ID of the guild.
   * @param channelId - The ID of the channel.
   * @returns A promise that resolves when the quiz has been told to move on.
   */
  public abstract nextQuizQuestion(guildId: string, channelId: string): Promise<void>;

  /**
   * Ends the current round early and moves to its results.
   *
   * @param guildId - The ID of the guild.
   * @param channelId - The ID of the channel.
   * @returns A promise that resolves when the quiz has been told to skip the round.
   */
  public abstract skipRound(guildId: string, channelId: string): Promise<void>;

  /**
   * Starts a quiz from a question bank, using the bank's rounds unless the quizmaster picked questions or a round.
   *
   * @param options - The bank, channel and the quizmaster's choices.
   * @returns A promise that resolves to an interaction response.
   */
  public async startQuiz(options: StartQuizOptions): Promise<APIInteractionResponse> {
    const { guildId, channelId, bankName, advanceMode, questionSelection, round } = options;
    if (isNullOrWhitespace(bankName)) {
      return createEphemeralResponse("There is no valid question bank name");
    }

    const questionBank = await this.quizStateStorage.getQuestionBank(guildId, bankName);
    const questions = questionBank.questions;
    if (questions.length === 0) {
      return createEphemeralResponse(`There are no valid questions in the question bank ${bankName}`);
    }

    let selectedQuestionNumbers: number[] | undefined;
    if (questionSelection !== undefined && !isNullOrWhitespace(questionSelection)) {
      const selection = parseQuestionSelection(questionSelection, questions.length);
      if (!selection.ok) {
        return createEphemeralResponse(selection.error);
      }
      selectedQuestionNumbers = selection.questionNumbers;
    }

    const config = await this.configStorage.getEffectiveConfig(guildId, bankName);
    const built = buildRounds({
      questions,
      roundConfigs: config.rounds,
      selectedQuestionNumbers,
      onlyRound: round,
      bankName,
    });
    if (!built.ok) {
      return createEphemeralResponse(built.error);
    }

    return await this.startQuizInternal({
      guildId,
      channelId,
      rounds: built.rounds,
      advanceMode: advanceMode ?? config.advanceMode,
      summaryDurationMs: config.summaryDurationMs,
      interQuestionMessages: config.interQuestionMessages,
    });
  }

  /**
   * Validates the rounds, stops any quiz already running in the channel, and starts the new one.
   *
   * @param settings - The rounds and settings to run with.
   * @returns A promise that resolves to an interaction response.
   */
  public async startQuizInternal(settings: QuizRunSettings): Promise<APIInteractionResponse> {
    const {
      guildId,
      channelId,
      rounds,
      advanceMode = QuizAdvanceMode.Auto,
      summaryDurationMs = 5000,
      interQuestionMessages = [],
    } = settings;

    const questions = rounds.flatMap((r) => r.questions);
    if (questions.length === 0) {
      return createEphemeralResponse("There are no valid questions");
    }

    const invalidQuestionIds = questions
      .filter((q) => q.question.trim() === "")
      .map((q) => q.questionId);
    if (invalidQuestionIds.length > 0) {
      return createEphemeralResponse(
        `There are invalid questions with IDs: ${invalidQuestionIds.join(", ")}`,
      );
    }

    const quiz: QuizState = {
      guildId,
      channelId,
      rounds,
      roundIndex: 0,
      currentQuestionId: undefined,
      roundScores: {},
      totalScores: {},
      answeredUsersForQuestion: [],
      correctUsersForQuestion: [],
      advanceMode,
      summaryDurationMs,
      interQuestionMessages,
    };

    await this.stopQuiz(guildId, channelId);
    await this.runQuiz(quiz);

    const roundText = rounds.length === 1 ? "1 round" : `${rounds.length} rounds`;
    const questionText = questions.length === 1 ? "1 question" : `${questions.length} questions`;
    const modeText =
      advanceMode === QuizAdvanceMode.Manual
        ? "manual mode: use /next_question to move on"
        : "automatic mode";
    return createEphemeralResponse(`Quiz started with ${roundText} and ${questionText} in ${modeText}.`);
  }

  /**
   * Reads an answer button press and passes it to {@link answerInteraction}.
   *
   * @param interaction - The interaction to handle.
   * @returns A promise that resolves to an interaction response.
   */
  public async handleAnswerInteraction(interaction: APIInteraction): Promise<APIInteractionResponse> {
    if (interaction.type !== InteractionType.MessageComponent) {
      return createEphemeralResponse("Invalid interaction type.");
    }

    if (!interaction.guild_id) {
      return createEphemeralResponse("Must have a valid guild id.");
    }

    if (!interaction.channel.id) {
      return createEphemeralResponse("Must have a valid channel");
    }

    const [, interactionId, selectedAnswerId] = interaction.data.custom_id.split("_");
    if (!selectedAnswerId) {
      return createEphemeralResponse("Could not find a valid answer response");
    }

    if (!interactionId) {
      return createEphemeralResponse("Could not find a valid interaction id");
    }

    const userId = interaction.member?.user.id;
    if (!userId) {
      return createEphemeralResponse("Could not find a valid user id");
    }

    return await this.answerInteraction(interaction.guild_id, interaction.channel.id, userId, selectedAnswerId);
  }

  /**
   * Records a user's answer.
   *
   * @param guildId - The ID of the guild.
   * @param channelId - The ID of the channel.
   * @param userId - The ID of the user.
   * @param selectedAnswerId - The ID of the selected answer.
   * @returns A promise that resolves to an interaction response.
   */
  public abstract answerInteraction(
    guildId: string,
    channelId: string,
    userId: string,
    selectedAnswerId: string,
  ): Promise<APIInteractionResponse>;
}
