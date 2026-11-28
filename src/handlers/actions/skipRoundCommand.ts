import type { IDiscordCommand } from "./discordCommand.interfaces.js";
import { SlashCommandBuilder, type SlashCommandOptionsOnlyBuilder } from "@discordjs/builders";
import type {
  APIChatInputApplicationCommandInteraction,
  APIInteractionResponse,
} from "discord-api-types/v10";
import {
  createEphemeralResponse,
  generateErrorResponse,
  generateOptionMissingErrorResponse,
} from "../../util/interactionHelpers.js";
import { QuizManagerFactoryManager } from "../quizManagerFactoryManager.js";

/** Handles the /skip_round slash command, which ends the current round and shows its results. */
export class SkipRoundCommand implements IDiscordCommand {
  private readonly quizStateManager: QuizManagerFactoryManager;

  /**
   * @param quizStateManager - The factory manager for quiz instances.
   */
  constructor(quizStateManager: QuizManagerFactoryManager) {
    this.quizStateManager = quizStateManager;
  }

  public readonly name = "skip_round";

  /**
   * Returns the slash command definition.
   *
   * @returns The slash command builder.
   */
  public data(): SlashCommandOptionsOnlyBuilder {
    return new SlashCommandBuilder()
      .setName(this.name)
      .setDescription("End the current round now and show its scores");
  }

  /**
   * Tells the quiz in this channel to skip the rest of its round.
   *
   * @param interaction - The incoming chat command interaction.
   * @returns A promise that resolves to an ephemeral interaction response.
   */
  public async execute(
    interaction: APIChatInputApplicationCommandInteraction,
  ): Promise<APIInteractionResponse> {
    try {
      const guildId = interaction.guild_id;
      if (!guildId) {
        return generateOptionMissingErrorResponse("guild id");
      }

      const quizManager = await this.quizStateManager.getQuizManager(guildId);
      await quizManager.skipRound(guildId, interaction.channel.id);
      return createEphemeralResponse("Skipping the rest of this round.");
    } catch (error) {
      return generateErrorResponse(error as Error);
    }
  }
}
