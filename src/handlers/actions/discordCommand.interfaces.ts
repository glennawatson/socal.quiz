import type {
  APIChatInputApplicationCommandInteraction,
  APIApplicationCommandAutocompleteInteraction,
  APIInteractionResponse,
  APICommandAutocompleteInteractionResponseCallbackData,
  APIMessageComponentInteraction,
  APIModalSubmitInteraction,
} from "discord-api-types/v10";
import type { SlashCommandOptionsOnlyBuilder } from "@discordjs/builders";

export interface IDiscordCommand {
  data(): SlashCommandOptionsOnlyBuilder;

  execute(
    interaction: APIChatInputApplicationCommandInteraction,
  ): Promise<APIInteractionResponse>;

  /** Optional handler for autocomplete interactions on this command's options. */
  handleAutocomplete?(
    interaction: APIApplicationCommandAutocompleteInteraction,
  ): Promise<APICommandAutocompleteInteractionResponseCallbackData>;

  readonly name: string; // Symbol property (optional)
}

/** A command that also handles its own message buttons, whose custom IDs start with `{name}_`. */
export interface IComponentHandlerCommand extends IDiscordCommand {
  handleComponent(interaction: APIMessageComponentInteraction): Promise<APIInteractionResponse>;
}

export interface IModalHandlerCommand extends IDiscordCommand {
  handleModalSubmit(
    interaction: APIModalSubmitInteraction,
  ): Promise<APIInteractionResponse>; // Handles modal submission
}
