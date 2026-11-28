import type { IDiscordCommand } from "./discordCommand.interfaces.ts";
import { SlashCommandBuilder, type SlashCommandOptionsOnlyBuilder } from "@discordjs/builders";
import type { APIChatInputApplicationCommandInteraction, APIInteractionResponse } from "discord-api-types/v10";
import {
  createEphemeralResponse,
  generateErrorResponse,
  generateOptionMissingErrorResponse,
  getIntegerOptionValue,
} from "../../util/interactionHelpers.ts";
import { QuizManagerFactoryManager } from "../quizManagerFactoryManager.ts";
import type { QuizManagerBase } from "../quizManagerBase.ts";
import type { LiveStatus } from "../quizProgress.ts";

/** The reply when a control for an open question is used while none is open. */
const NoOpenQuestion = "No question is open in this channel right now.";

/**
 * Runs a quizmaster control on the quiz in the command's channel, if the quiz is in the phase the control is for.
 * Sending it at another moment would do nothing now, so the quizmaster is told instead.
 *
 * @param factory - The factory manager for quiz instances.
 * @param interaction - The command interaction.
 * @param phase - The phase the control works in.
 * @param notNow - What to tell the quizmaster when the quiz is not in that phase.
 * @param action - What to do with the channel's quiz.
 * @returns The private confirmation, or an error.
 */
async function controlQuiz(
  factory: QuizManagerFactoryManager,
  interaction: APIChatInputApplicationCommandInteraction,
  phase: LiveStatus["phase"],
  notNow: string,
  action: (manager: QuizManagerBase, guildId: string, channelId: string) => Promise<string>,
): Promise<APIInteractionResponse> {
  try {
    const guildId = interaction.guild_id;
    if (!guildId) {
      return generateOptionMissingErrorResponse("guild id");
    }

    const manager = await factory.getQuizManager(guildId);
    const status = await manager.getLiveStatus(guildId, interaction.channel.id);
    if (status?.phase !== phase) {
      return createEphemeralResponse(notNow);
    }
    return createEphemeralResponse(await action(manager, guildId, interaction.channel.id));
  } catch (error) {
    return generateErrorResponse(error as Error);
  }
}

/** Handles /extend_time, which gives the open question more time. */
export class ExtendTimeCommand implements IDiscordCommand {
  private readonly factory: QuizManagerFactoryManager;

  /**
   * @param factory - The factory manager for quiz instances.
   */
  constructor(factory: QuizManagerFactoryManager) {
    this.factory = factory;
  }

  public readonly name = "extend_time";

  /**
   * Returns the slash command definition.
   *
   * @returns The slash command builder.
   */
  public data(): SlashCommandOptionsOnlyBuilder {
    return new SlashCommandBuilder()
      .setName(this.name)
      .setDescription("Give the open question more time")
      .addIntegerOption((option) =>
        option
          .setName("seconds")
          .setDescription("How many seconds to add (default 10)")
          .setMinValue(1)
          .setMaxValue(120)
          .setRequired(false),
      );
  }

  /**
   * Adds time to the open question.
   *
   * @param interaction - The incoming chat command interaction.
   * @returns A private confirmation.
   */
  public async execute(interaction: APIChatInputApplicationCommandInteraction): Promise<APIInteractionResponse> {
    const seconds = getIntegerOptionValue(interaction.data.options, "seconds") ?? 10;
    return await controlQuiz(this.factory, interaction, "question", NoOpenQuestion, async (manager, guildId, channelId) => {
      await manager.extendTime(guildId, channelId, seconds);
      return `Added ${seconds} seconds to the question.`;
    });
  }
}

/** Handles /pause_quiz, which stops the open question's clock. */
export class PauseQuizCommand implements IDiscordCommand {
  private readonly factory: QuizManagerFactoryManager;

  /**
   * @param factory - The factory manager for quiz instances.
   */
  constructor(factory: QuizManagerFactoryManager) {
    this.factory = factory;
  }

  public readonly name = "pause_quiz";

  /**
   * Returns the slash command definition.
   *
   * @returns The slash command builder.
   */
  public data(): SlashCommandOptionsOnlyBuilder {
    return new SlashCommandBuilder().setName(this.name).setDescription("Pause the open question's timer");
  }

  /**
   * Pauses the open question.
   *
   * @param interaction - The incoming chat command interaction.
   * @returns A private confirmation.
   */
  public async execute(interaction: APIChatInputApplicationCommandInteraction): Promise<APIInteractionResponse> {
    return await controlQuiz(this.factory, interaction, "question", NoOpenQuestion, async (manager, guildId, channelId) => {
      await manager.pauseQuiz(guildId, channelId);
      return "Paused. Use /resume_quiz to carry on.";
    });
  }
}

/** Handles /resume_quiz, which restarts a paused question's clock. */
export class ResumeQuizCommand implements IDiscordCommand {
  private readonly factory: QuizManagerFactoryManager;

  /**
   * @param factory - The factory manager for quiz instances.
   */
  constructor(factory: QuizManagerFactoryManager) {
    this.factory = factory;
  }

  public readonly name = "resume_quiz";

  /**
   * Returns the slash command definition.
   *
   * @returns The slash command builder.
   */
  public data(): SlashCommandOptionsOnlyBuilder {
    return new SlashCommandBuilder().setName(this.name).setDescription("Resume a paused question");
  }

  /**
   * Resumes the paused question.
   *
   * @param interaction - The incoming chat command interaction.
   * @returns A private confirmation.
   */
  public async execute(interaction: APIChatInputApplicationCommandInteraction): Promise<APIInteractionResponse> {
    return await controlQuiz(this.factory, interaction, "paused", "The quiz here is not paused.", async (manager, guildId, channelId) => {
      await manager.resumeQuiz(guildId, channelId);
      return "Resumed.";
    });
  }
}
