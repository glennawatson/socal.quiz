import {
  type APIChatInputApplicationCommandInteraction,
  ApplicationCommandOptionType,
  ApplicationCommandType,
  ChannelType,
  InteractionType,
  Locale,
} from "discord-api-types/v10";

export function generateBankOptions(
  guildId: string | undefined,
  bankName: string,
) {
  const interaction: APIChatInputApplicationCommandInteraction = {
    ...(guildId === undefined ? {} : { guild_id: guildId }),
    attachment_size_limit: 10 * 1024 * 1024,
    channel_id: "channel-id",
    channel: { id: "channel-id", type: ChannelType.GuildVoice },
    id: "next_question",
    application_id: "",
    type: InteractionType.ApplicationCommand,
    token: "",
    version: 1,
    app_permissions: "",
    locale: Locale.EnglishUS,
    entitlements: [],
    authorizing_integration_owners: {},
    data: {
      id: "data",
      type: ApplicationCommandType.ChatInput,
      name: "",
      options: [
        {
          name: "bankname",
          value: bankName,
          type: ApplicationCommandOptionType.String,
        },
      ],
    },
  };

  return interaction;
}
