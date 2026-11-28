import { REST } from "@discordjs/rest";
import { ModalBuilder } from "@discordjs/builders";
import { Temporal } from "temporal-polyfill";
import type { IQuestionStorage } from "../util/IQuestionStorage.interfaces.ts";
import { createQuizState, type QuizRound, type QuizState } from "./quizState.interfaces.ts";
import {
  type APIInteraction,
  type APIInteractionResponse,
  InteractionResponseType,
  InteractionType,
  TextInputStyle,
} from "discord-api-types/v10";
import { createEphemeralResponse, getComponentValue, isNullOrWhitespace } from "../util/interactionHelpers.ts";
import { createLabeledTextInput } from "../util/commandHelpers.ts";
import type { GuildQuizConfigStorage } from "../util/guildQuizConfigStorage.ts";
import {
  defaultQuizConfig,
  type InterQuestionMessage,
  QuizAdvanceMode,
  type QuizFormat,
  type ScoringRules,
} from "../quizConfig.interfaces.ts";
import type { Question } from "../question.interfaces.ts";
import { buildRounds, parseQuestionSelection, prepareAnswers } from "./quizRounds.ts";
import { type AnswerEvent, snowflakeTime } from "./answerEvent.interfaces.ts";
import type { LiveStatus } from "./quizProgress.ts";
import type { PlayerCorrection } from "./playerCorrection.ts";
import { resolveLocale, t } from "./i18n.ts";

/** The reply when a start is refused because a game is already running in the channel. */
export const QuizAlreadyRunning = "A quiz is already running in this channel. Stop it with /stop_quiz first.";

/** How every successful start reply begins. */
const QuizStartedPrefix = "Quiz started";

/**
 * Whether a start reply says the quiz started, rather than why it could not.
 *
 * @param response - The reply from {@link QuizManagerBase.startQuiz}.
 * @returns True if the quiz started.
 */
export function quizStarted(response: APIInteractionResponse): boolean {
  return (
    response.type === InteractionResponseType.ChannelMessageWithSource &&
    (response.data.content ?? "").startsWith(QuizStartedPrefix)
  );
}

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
  /** Overrides the configured game format. */
  format?: QuizFormat | undefined;
  /** 1-based question numbers and ranges to play as one round, such as "1,3,5-7". */
  questionSelection?: string | undefined;
  /** A single 1-based round number to play. */
  round?: number | undefined;
  /** Only play questions with this tag. */
  tag?: string | undefined;
  /** Play this many random questions as one round. */
  randomCount?: number | undefined;
  /** Shuffle the questions within each round. */
  shuffle?: boolean | undefined;
  /** The server's language, used unless the guild config sets one. */
  locale?: string | undefined;
}

/** The settings a quiz runs with once its rounds are worked out. */
export interface QuizRunSettings {
  /** The guild to run the quiz in. */
  guildId: string;
  /** The channel to run the quiz in. */
  channelId: string;
  /** The bank being played. */
  bankName?: string | undefined;
  /** The rounds to play. */
  rounds: QuizRound[];
  /** Questions kept back for a tie-breaker. */
  spareQuestions?: Question[] | undefined;
  /** For order questions, the shuffled order players see. */
  displayOrders?: Record<string, string[]> | undefined;
  /** Whether the quiz moves on by itself or waits for the quizmaster. */
  advanceMode?: QuizAdvanceMode | undefined;
  /** Milliseconds to show each answer summary before moving on in auto mode. */
  summaryDurationMs?: number | undefined;
  /** Messages posted between questions. */
  interQuestionMessages?: InterQuestionMessage[] | undefined;
  /** The scoring rules. */
  rules?: ScoringRules | undefined;
  /** How the game is played. */
  format?: QuizFormat | undefined;
  /** Team roles. */
  teamRoleIds?: string[] | undefined;
  /** The language for the bot's messages. */
  locale?: string | undefined;
}

/**
 * Abstract base class for managing quizzes.
 *
 * Provides shared logic for starting quizzes and for the buttons and forms players use while one runs.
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
  protected constructor(rest: REST, quizStateStorage: IQuestionStorage, configStorage: GuildQuizConfigStorage) {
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
   * Whether a quiz is running in the specified guild and channel.
   *
   * @param guildId - The ID of the guild.
   * @param channelId - The ID of the channel.
   * @returns True if a quiz is running there.
   */
  public abstract isQuizRunning(guildId: string, channelId: string): Promise<boolean>;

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
   * Gives the open question more time.
   *
   * @param guildId - The ID of the guild.
   * @param channelId - The ID of the channel.
   * @param seconds - How many seconds to add.
   * @returns A promise that resolves when the quiz has been told.
   */
  public abstract extendTime(guildId: string, channelId: string, seconds: number): Promise<void>;

  /**
   * Pauses the open question.
   *
   * @param guildId - The ID of the guild.
   * @param channelId - The ID of the channel.
   * @returns A promise that resolves when the quiz has been told.
   */
  public abstract pauseQuiz(guildId: string, channelId: string): Promise<void>;

  /**
   * Resumes a paused question.
   *
   * @param guildId - The ID of the guild.
   * @param channelId - The ID of the channel.
   * @returns A promise that resolves when the quiz has been told.
   */
  public abstract resumeQuiz(guildId: string, channelId: string): Promise<void>;

  /**
   * Sends a quizmaster's fix to a player to the quiz running in a channel.
   *
   * @param guildId - The ID of the guild.
   * @param channelId - The ID of the channel.
   * @param correction - The fix.
   * @returns Whether a quiz was running to receive it.
   */
  public abstract correctPlayer(guildId: string, channelId: string, correction: PlayerCorrection): Promise<boolean>;

  /**
   * Passes a player's answer or hint request to the running quiz.
   *
   * @param guildId - The ID of the guild.
   * @param channelId - The ID of the channel.
   * @param event - What the player did.
   * @returns Whether a quiz was running to receive it.
   */
  public abstract raiseAnswer(guildId: string, channelId: string, event: AnswerEvent): Promise<boolean>;

  /**
   * Reads the running quiz's live status.
   *
   * @param guildId - The ID of the guild.
   * @param channelId - The ID of the channel.
   * @returns The status, or undefined if no quiz is running there.
   */
  public abstract getLiveStatus(guildId: string, channelId: string): Promise<LiveStatus | undefined>;

  /**
   * Starts a quiz from a question bank, using the bank's rounds unless the quizmaster picked questions, a round,
   * a tag or a random number of questions.
   *
   * @param options - The bank, channel and the quizmaster's choices.
   * @returns A promise that resolves to an interaction response.
   */
  public async startQuiz(options: StartQuizOptions): Promise<APIInteractionResponse> {
    const { guildId, channelId, bankName, advanceMode, questionSelection, round, tag, randomCount } = options;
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
      tag,
      randomCount,
      shuffleQuestions: options.shuffle,
      bankName,
    });
    if (!built.ok) {
      return createEphemeralResponse(built.error);
    }

    const prepared = prepareAnswers(built.rounds, config.shuffleAnswers);
    const spare = prepareAnswers([{ name: "", questions: built.spareQuestions }], false);
    return await this.startQuizInternal({
      guildId,
      channelId,
      bankName,
      rounds: prepared.rounds,
      spareQuestions: built.spareQuestions,
      displayOrders: { ...prepared.displayOrders, ...spare.displayOrders },
      advanceMode: advanceMode ?? config.advanceMode,
      summaryDurationMs: config.summaryDurationMs,
      interQuestionMessages: config.interQuestionMessages,
      rules: config.scoring,
      format: options.format ?? config.format,
      teamRoleIds: config.teamRoleIds,
      locale: resolveLocale(config.locale ?? options.locale),
    });
  }

  /**
   * Validates the rounds, stops any quiz already running in the channel, and starts the new one.
   *
   * @param settings - The rounds and settings to run with.
   * @returns A promise that resolves to an interaction response.
   */
  public async startQuizInternal(settings: QuizRunSettings): Promise<APIInteractionResponse> {
    const { guildId, channelId, rounds, advanceMode = QuizAdvanceMode.Auto } = settings;
    const questions = rounds.flatMap((r) => r.questions);
    if (questions.length === 0) {
      return createEphemeralResponse("There are no valid questions");
    }

    const invalidQuestionIds = questions.filter((q) => q.question.trim() === "").map((q) => q.questionId);
    if (invalidQuestionIds.length > 0) {
      return createEphemeralResponse(`There are invalid questions with IDs: ${invalidQuestionIds.join(", ")}`);
    }

    const quiz = createQuizState({
      guildId,
      channelId,
      bankName: settings.bankName ?? "",
      startedAt: Temporal.Now.instant().toString(),
      locale: settings.locale ?? "en",
      rounds,
      spareQuestions: settings.spareQuestions ?? [],
      displayOrders: settings.displayOrders ?? {},
      advanceMode,
      format: settings.format ?? defaultQuizConfig.format,
      rules: settings.rules ?? defaultQuizConfig.scoring,
      teamRoleIds: settings.teamRoleIds ?? [],
      summaryDurationMs: settings.summaryDurationMs ?? defaultQuizConfig.summaryDurationMs,
      interQuestionMessages: settings.interQuestionMessages ?? [],
    });

    // Never stop a running game implicitly: a scheduled or second start would end someone's game without warning.
    if (await this.isQuizRunning(guildId, channelId)) {
      return createEphemeralResponse(QuizAlreadyRunning);
    }
    await this.runQuiz(quiz);

    const roundText = rounds.length === 1 ? "1 round" : `${rounds.length} rounds`;
    const questionText = questions.length === 1 ? "1 question" : `${questions.length} questions`;
    const modeText =
      advanceMode === QuizAdvanceMode.Manual ? "manual mode: use /next_question to move on" : "automatic mode";
    return createEphemeralResponse(`${QuizStartedPrefix} with ${roundText} and ${questionText} in ${modeText}.`);
  }

  /**
   * Handles what players press while a quiz runs: answer buttons (and wager copies), the Answer button that
   * opens a form for typed answers, the submitted form, and the hint button.
   *
   * @param interaction - The button press or form submission.
   * @returns The private reply to the player, or the answer form.
   */
  public async handlePlayerInteraction(interaction: APIInteraction): Promise<APIInteractionResponse> {
    const guildId = interaction.guild_id;
    const channelId = interaction.channel?.id;
    const member = interaction.member;
    const locale = ("locale" in interaction ? interaction.locale : undefined) ?? interaction.guild_locale;
    if (!guildId || !channelId || !member) {
      return createEphemeralResponse("This only works in a server channel.");
    }

    const base = {
      userId: member.user.id,
      roles: member.roles,
      token: interaction.token,
      applicationId: interaction.application_id,
      answeredAtMs: snowflakeTime(interaction.id),
    };

    if (interaction.type === InteractionType.ModalSubmit) {
      const [, questionId, wager] = interaction.data.custom_id.split("_");
      const text = getComponentValue(interaction.data.components, "answer") ?? "";
      const event: AnswerEvent = { ...base, kind: "answer", questionId, text, boosted: wager === "b" };
      return await this.confirm(guildId, channelId, event, locale);
    }

    if (interaction.type !== InteractionType.MessageComponent) {
      return createEphemeralResponse("Invalid interaction type.");
    }

    const [action, questionId, answerId, wager] = interaction.data.custom_id.split("_");
    if (action === "answer" && questionId && answerId) {
      const event: AnswerEvent = { ...base, kind: "answer", questionId, selectedAnswerId: answerId, boosted: wager === "b" };
      return await this.confirm(guildId, channelId, event, locale);
    }

    if (action === "answertext" && questionId) {
      return await this.answerForm(guildId, channelId, questionId, answerId === "b", locale);
    }

    if (action === "hint" && questionId) {
      return await this.hint(guildId, channelId, questionId, base, locale);
    }

    return createEphemeralResponse("Could not find a valid answer response");
  }

  /**
   * Passes an answer to the quiz and confirms it privately.
   *
   * @param guildId - The guild.
   * @param channelId - The channel.
   * @param event - The answer.
   * @param locale - The player's language.
   * @returns The private confirmation.
   */
  private async confirm(
    guildId: string,
    channelId: string,
    event: AnswerEvent,
    locale: string | undefined,
  ): Promise<APIInteractionResponse> {
    // Raising an event on a finished game, or for a question that has closed, still succeeds, so check first
    // rather than tell a player that an answer counted when the quiz will ignore it.
    const status = await this.getLiveStatus(guildId, channelId);
    if (status?.phase !== "question" || status.questionId !== event.questionId) {
      return createEphemeralResponse(t(locale, "noQuizRunning"));
    }
    const received = await this.raiseAnswer(guildId, channelId, event);
    if (!received) {
      return createEphemeralResponse(t(locale, "noQuizRunning"));
    }
    return createEphemeralResponse(t(locale, event.boosted ? "wagerLocked" : "answerLocked"));
  }

  /**
   * Opens the form for typing an answer, worded for the question's type.
   *
   * @param guildId - The guild.
   * @param channelId - The channel.
   * @param questionId - The question being answered.
   * @param wager - Whether the player is wagering.
   * @param locale - The player's language.
   * @returns The form, or a note that no question is open.
   */
  private async answerForm(
    guildId: string,
    channelId: string,
    questionId: string,
    wager: boolean,
    locale: string | undefined,
  ): Promise<APIInteractionResponse> {
    const status = await this.getLiveStatus(guildId, channelId);
    if (status?.questionId !== questionId) {
      return createEphemeralResponse(t(locale, "noQuizRunning"));
    }

    const label = status.type === "number" ? "modalNumber" : status.type === "order" ? "modalOrder" : "modalLabel";
    const modal = new ModalBuilder()
      .setCustomId(`answermodal_${questionId}${wager ? "_b" : ""}`)
      .setTitle(`${wager ? "🔥 " : ""}${t(locale, "modalTitle")}`)
      .addLabelComponents(
        createLabeledTextInput("answer", t(locale, label), TextInputStyle.Short, {
          description: status.question,
          // An answer is a word, a number or a few letters; this keeps it readable in the reveal.
          maxLength: 200,
        }),
      );
    return { type: InteractionResponseType.Modal, data: modal.toJSON() };
  }

  /**
   * Gives a player the hint, privately, and records that they used it (halving their points for the question).
   * Without a written hint, a choice question gets a 50:50 that rules out two wrong answers.
   *
   * @param guildId - The guild.
   * @param channelId - The channel.
   * @param questionId - The question.
   * @param base - The player's details.
   * @param locale - The player's language.
   * @returns The private hint.
   */
  private async hint(
    guildId: string,
    channelId: string,
    questionId: string,
    base: Omit<AnswerEvent, "kind">,
    locale: string | undefined,
  ): Promise<APIInteractionResponse> {
    const status = await this.getLiveStatus(guildId, channelId);
    if (status?.questionId !== questionId) {
      return createEphemeralResponse(t(locale, "noQuizRunning"));
    }

    let message: string;
    if (status.hint) {
      message = t(locale, "hintText", { hint: status.hint });
    } else {
      // Only answers still shown can be ruled out, so their letters are always known.
      const [first, second] = (status.answers ?? [])
        .filter((a) => status.fiftyFiftyAnswerIds?.includes(a.answerId))
        .map((a) => a.letter);
      if (first === undefined || second === undefined) {
        return createEphemeralResponse(t(locale, "noHint"));
      }
      message = t(locale, "hintFiftyFifty", { first, second });
    }

    await this.raiseAnswer(guildId, channelId, { ...base, kind: "hint", questionId });
    return createEphemeralResponse(message);
  }
}
