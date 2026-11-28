import type { IDiscordCommand } from "./discordCommand.interfaces.ts";
import type {
  APIChatInputApplicationCommandInteraction,
  APIInteractionResponse,
} from "discord-api-types/v10";
import {
  generateErrorResponse,
  generateOptionMissingErrorResponse,
  getBooleanOptionValue,
  getIntegerOptionValue,
  getOptionValue,
} from "../../util/interactionHelpers.ts";
import { SlashCommandBuilder, type SlashCommandOptionsOnlyBuilder } from "@discordjs/builders";
import { QuizManagerFactoryManager } from "../quizManagerFactoryManager.ts";
import { QuizAdvanceMode, QuizFormat } from "../../quizConfig.interfaces.ts";

/** Handles the /start_quiz slash command, which starts a game from a question bank. */
export class StartQuizCommand implements IDiscordCommand {
  private readonly quizStateManager: QuizManagerFactoryManager;

  /**
   * @param quizStateManager - The factory manager for quiz instances.
   */
  constructor(quizStateManager: QuizManagerFactoryManager) {
    this.quizStateManager = quizStateManager;
  }

  public readonly name = "start_quiz";

  /**
   * Returns the slash command definition: the bank, the mode, and optionally which questions or round to play.
   *
   * @returns The slash command builder.
   */
  public data(): SlashCommandOptionsOnlyBuilder {
    return new SlashCommandBuilder()
      .setName(this.name)
      .setDescription("Start a quiz from a question bank")
      .addStringOption((option) =>
        option
          .setName("bankname")
          .setDescription("The question bank to play")
          .setRequired(true)
          .setAutocomplete(true),
      )
      .addStringOption((option) =>
        option
          .setName("mode")
          .setDescription("Automatic runs through the bank on timers; manual waits for /next_question")
          .addChoices(
            { name: "Automatic", value: QuizAdvanceMode.Auto },
            { name: "Manual", value: QuizAdvanceMode.Manual },
          )
          .setRequired(false),
      )
      .addStringOption((option) =>
        option
          .setName("format")
          .setDescription("How this game is played; unset uses the server's setting")
          .addChoices(
            { name: "Classic: most points wins", value: QuizFormat.Classic },
            { name: "Last one standing: one miss and you're out", value: QuizFormat.LastStanding },
            { name: "Three lives: three misses and you're out", value: QuizFormat.ThreeLives },
            { name: "Fastest finger: only the quickest right answer scores", value: QuizFormat.FastestFinger },
          )
          .setRequired(false),
      )
      .addStringOption((option) =>
        option
          .setName("questions")
          .setDescription("Only play these question numbers as one round, for example 1,3,5-7")
          .setMaxLength(200)
          .setRequired(false),
      )
      .addIntegerOption((option) =>
        option
          .setName("round")
          .setDescription("Only play this round of the bank")
          .setMinValue(1)
          .setRequired(false),
      )
      .addIntegerOption((option) =>
        option
          .setName("count")
          .setDescription("Play this many random questions from the bank as one round")
          .setMinValue(1)
          .setMaxValue(100)
          .setRequired(false),
      )
      .addStringOption((option) =>
        option
          .setName("tag")
          .setDescription("Only play questions with this tag")
          .setMaxLength(50)
          .setRequired(false),
      )
      .addBooleanOption((option) =>
        option.setName("shuffle").setDescription("Shuffle the questions in each round").setRequired(false),
      );
  }

  /**
   * Starts a quiz in the channel the command was used in.
   *
   * @param interaction - The incoming chat command interaction.
   * @returns A promise that resolves to an interaction response.
   */
  public async execute(
    interaction: APIChatInputApplicationCommandInteraction,
  ): Promise<APIInteractionResponse> {
    try {
      const guildId = interaction.guild_id;
      if (!guildId) {
        return generateOptionMissingErrorResponse("guild_id");
      }

      const bankName = getOptionValue(interaction.data.options, "bankname");
      if (!bankName) {
        return generateOptionMissingErrorResponse("bankname");
      }

      const mode = getOptionValue(interaction.data.options, "mode");
      const advanceMode = Object.values(QuizAdvanceMode).find((m) => m === mode);
      const formatChoice = getOptionValue(interaction.data.options, "format");
      const format = Object.values(QuizFormat).find((f) => f === formatChoice);
      const questionSelection = getOptionValue(interaction.data.options, "questions");
      const options = interaction.data.options;
      const round = getIntegerOptionValue(options, "round");

      const quizManager = await this.quizStateManager.getQuizManager(guildId);
      return await quizManager.startQuiz({
        guildId,
        channelId: interaction.channel.id,
        bankName,
        advanceMode,
        format,
        questionSelection,
        round,
        randomCount: getIntegerOptionValue(options, "count"),
        tag: getOptionValue(options, "tag"),
        shuffle: getBooleanOptionValue(options, "shuffle"),
        locale: interaction.guild_locale,
      });
    } catch (error) {
      return generateErrorResponse(error as Error);
    }
  }
}
