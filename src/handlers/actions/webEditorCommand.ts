import type { IDiscordCommand } from "./discordCommand.interfaces.ts";
import { SlashCommandBuilder, type SlashCommandOptionsOnlyBuilder } from "@discordjs/builders";
import {
  type APIButtonComponentWithURL,
  type APIChatInputApplicationCommandInteraction,
  type APIInteractionResponse,
  ButtonStyle,
  ComponentType,
  InteractionResponseType,
  MessageFlags,
} from "discord-api-types/v10";
import {
  createEphemeralResponse,
  generateOptionMissingErrorResponse,
  getOptionValue,
} from "../../util/interactionHelpers.ts";

/** Discord allows link button URLs of up to 512 characters. */
const MaxButtonUrl = 512;

/**
 * Builds the website links for a guild, opening one bank's editor when a bank is named.
 *
 * @param webClientUrl - Where the website is hosted.
 * @param guildId - The guild.
 * @param bankName - The bank to open, if any.
 * @returns The editor, control room and settings addresses.
 */
export function webConsoleLinks(
  webClientUrl: string,
  guildId: string,
  bankName: string | undefined,
): { editor: string; live: string; settings: string } {
  const guild = new URL(`guilds/${encodeURIComponent(guildId)}/`, webClientUrl.endsWith("/") ? webClientUrl : `${webClientUrl}/`);
  const banks = new URL("banks", guild).href;
  const bank = bankName ? new URL(`banks/${encodeURIComponent(bankName)}`, guild).href : banks;
  return {
    // A very long bank name could pass Discord's limit; fall back to the list of banks.
    editor: bank.length <= MaxButtonUrl ? bank : banks,
    live: new URL("live", guild).href,
    settings: new URL("settings", guild).href,
  };
}

/** Handles the /web_editor slash command, which gives a quizmaster links to the website for editing questions. */
export class WebEditorCommand implements IDiscordCommand {
  private readonly webClientUrl: string | undefined;

  /**
   * @param webClientUrl - Where the website is hosted, from the `WEB_CLIENT_URL` setting.
   */
  constructor(webClientUrl: string | undefined) {
    this.webClientUrl = webClientUrl;
  }

  public readonly name = "web_editor";

  /**
   * Returns the slash command definition.
   *
   * @returns The slash command builder.
   */
  public data(): SlashCommandOptionsOnlyBuilder {
    return new SlashCommandBuilder()
      .setName(this.name)
      .setDescription("Open the website to edit questions, with pictures")
      .addStringOption((option) =>
        option
          .setName("bankname")
          .setDescription("Open this question bank straight away")
          .setAutocomplete(true)
          .setRequired(false),
      );
  }

  /**
   * Replies privately with buttons that open the website.
   *
   * @param interaction - The incoming chat command interaction.
   * @returns A promise that resolves to an ephemeral reply with link buttons.
   */
  public execute(interaction: APIChatInputApplicationCommandInteraction): Promise<APIInteractionResponse> {
    return Promise.resolve(this.reply(interaction));
  }

  /**
   * Builds the private reply.
   *
   * @param interaction - The incoming chat command interaction.
   * @returns An ephemeral reply with link buttons, or an explanation of what is missing.
   */
  private reply(interaction: APIChatInputApplicationCommandInteraction): APIInteractionResponse {
    const guildId = interaction.guild_id;
    if (!guildId) return generateOptionMissingErrorResponse("guild id");
    if (!this.webClientUrl) {
      return createEphemeralResponse("The website's address is not set up. Ask whoever runs the bot to set WEB_CLIENT_URL.");
    }

    const bankName = getOptionValue(interaction.data.options, "bankname");
    const links = webConsoleLinks(this.webClientUrl, guildId, bankName);
    const link = (label: string, url: string): APIButtonComponentWithURL => ({
      type: ComponentType.Button,
      style: ButtonStyle.Link,
      label,
      url,
    });

    return {
      type: InteractionResponseType.ChannelMessageWithSource,
      data: {
        content: "Sign in with Discord on the website to edit questions and pictures. Changes are used the next time a quiz starts.",
        flags: MessageFlags.Ephemeral,
        components: [
          {
            type: ComponentType.ActionRow,
            components: [
              link(bankName ? "Edit this bank" : "Edit question banks", links.editor),
              link("Control room", links.live),
              link("Settings", links.settings),
            ],
          },
        ],
        allowed_mentions: { parse: [] },
      },
    };
  }
}
