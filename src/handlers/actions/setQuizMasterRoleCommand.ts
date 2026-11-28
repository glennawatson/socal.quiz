import type { IDiscordCommand } from "./discordCommand.interfaces.js";
import { SlashCommandBuilder, type SlashCommandOptionsOnlyBuilder } from "@discordjs/builders";
import {
  type APIChatInputApplicationCommandInteraction,
  type APIInteractionResponse,
  PermissionFlagsBits,
} from "discord-api-types/v10";
import {
  createEphemeralResponse,
  generateErrorResponse,
  generateOptionMissingErrorResponse,
  getRoleOptionValue,
} from "../../util/interactionHelpers.js";
import { DefaultConfigScope, type GuildQuizConfigStorage } from "../../util/guildQuizConfigStorage.js";

/**
 * Handles the /set_quizmaster_role slash command, which picks the Discord role whose members
 * can run quizzes and edit questions.
 */
export class SetQuizMasterRoleCommand implements IDiscordCommand {
  private readonly configStorage: GuildQuizConfigStorage;

  /**
   * @param configStorage - The guild quiz config, where the role is saved.
   */
  constructor(configStorage: GuildQuizConfigStorage) {
    this.configStorage = configStorage;
  }

  public readonly name = "set_quizmaster_role";

  /**
   * Returns the slash command definition. Discord shows its own role picker for the option.
   *
   * @returns The slash command builder.
   */
  public data(): SlashCommandOptionsOnlyBuilder {
    return new SlashCommandBuilder()
      .setName(this.name)
      .setDescription("Choose the Discord role whose members can run quizzes and edit questions")
      .addRoleOption((option) =>
        option.setName("role").setDescription("The quizmaster role").setRequired(true),
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);
  }

  /**
   * Saves the chosen role as the guild's quizmaster role, keeping the guild's other settings.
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

      const roleId = getRoleOptionValue(interaction.data.options, "role");
      if (!roleId) {
        return generateOptionMissingErrorResponse("role");
      }

      const existing = await this.configStorage.getConfig(guildId, DefaultConfigScope);
      await this.configStorage.upsertConfig({
        ...existing,
        guildId,
        scope: DefaultConfigScope,
        quizMasterRoleId: roleId,
      });

      return createEphemeralResponse(
        `Members of <@&${roleId}> can now run quizzes and edit questions, here and in the web editor.`,
      );
    } catch (error) {
      return generateErrorResponse(error as Error);
    }
  }
}
