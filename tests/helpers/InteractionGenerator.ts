import {
  type APIApplicationCommandInteractionDataStringOption,
  type APIChatInputApplicationCommandInteraction,
  type APIModalSubmitInteraction,
  ApplicationCommandOptionType,
  ApplicationCommandType,
  ChannelType,
  ComponentType,
  GuildMemberFlags,
  InteractionType,
  Locale,
} from "discord-api-types/v10";

class InteractionGenerator {
  static generateModalSubmit(
    guildId: string,
    bankName: string,
    question: string,
    answersInput: string[],
    correctAnswerIndex: number | string | undefined,
    imageUrl?: string,
  ): APIModalSubmitInteraction {
    return {
      guild_id: guildId,
      channel_id: "channel-id",
      channel: { id: "channel-id", type: ChannelType.GuildVoice },
      id: "add_question_modal",
      application_id: "",
      type: InteractionType.ModalSubmit,
      token: "",
      version: 1,
      app_permissions: "",
      locale: Locale.EnglishUS,
      entitlements: [],
      authorizing_integration_owners: {},
      attachment_size_limit: 8388608,
      data: {
        custom_id: "add_question_to_bank",
        components: [
          {
            type: ComponentType.ActionRow,
            id: 6,
            components: [
              {
                type: ComponentType.TextInput as const,
                id: 1,
                custom_id: "bankname",
                value: bankName,
              },
            ],
          },
          {
            type: ComponentType.ActionRow,
            id: 7,
            components: [
              {
                type: ComponentType.TextInput as const,
                id: 2,
                custom_id: "questionText",
                value: question,
              },
            ],
          },
          {
            type: ComponentType.ActionRow,
            id: 8,
            components: [
              {
                type: ComponentType.TextInput as const,
                id: 3,
                custom_id: "answers",
                value: answersInput.join(", "),
              },
            ],
          },
          {
            type: ComponentType.ActionRow,
            id: 9,
            components: [
              {
                type: ComponentType.TextInput as const,
                id: 4,
                custom_id: "correctAnswerIndex",
                value: correctAnswerIndex?.toString() ?? "",
              },
            ],
          },
          {
            type: ComponentType.ActionRow,
            id: 10,
            components: [
              {
                type: ComponentType.TextInput as const,
                id: 5,
                custom_id: "imageUrl",
                value: imageUrl ?? "",
              },
            ],
          },
        ],
      },
    };
  }

  static generateAddQuestionOptions(
    userId: string,
    bankName: string,
    question: string,
    inputAnswers: string[],
    correctAnswerIndex: number,
  ): APIChatInputApplicationCommandInteraction {
    const answers: APIApplicationCommandInteractionDataStringOption[] =
      inputAnswers.map((answer, index) => ({
        name: `answer${index + 1}`,
        type: ApplicationCommandOptionType.String,
        value: answer,
      }));

    return {
      app_permissions: "",
      authorizing_integration_owners: {},
      channel: { id: "channel-id", type: ChannelType.GuildVoice },
      entitlements: [],
      locale: Locale.EnglishUS,
      attachment_size_limit: 8388608,
      version: 1,
      type: InteractionType.ApplicationCommand,
      data: {
        id: "command-id",
        name: "add_question",
        options: [
          {
            name: "bankname",
            type: ApplicationCommandOptionType.String,
            value: bankName,
          },
          {
            name: "question",
            type: ApplicationCommandOptionType.String,
            value: question,
          },
          ...answers,
          {
            name: "correctanswer",
            type: ApplicationCommandOptionType.Integer,
            value: correctAnswerIndex,
          },
        ],
        resolved: {},
        type: ApplicationCommandType.ChatInput,
      },
      guild_id: userId,
      channel_id: "channel-id",
      member: {
        user: {
          id: userId,
          username: "username",
          discriminator: "0001",
          avatar: "avatar-hash",
          global_name: userId,
        },
        roles: [],
        premium_since: null,
        permissions: "0",
        pending: false,
        mute: false,
        deaf: false,
        joined_at: "",
        flags: GuildMemberFlags.CompletedOnboarding,
      },
      token: "interaction-token",
      id: "interaction-id",
      application_id: "application-id",
    };
  }

  static generateBankOptions(
    userId: string,
    bankName: string,
  ): APIChatInputApplicationCommandInteraction {
    return {
      app_permissions: "",
      authorizing_integration_owners: {},
      channel: { id: "channel-id", type: ChannelType.GuildVoice },
      entitlements: [],
      locale: Locale.EnglishUS,
      attachment_size_limit: 8388608,
      version: 1,
      type: InteractionType.ApplicationCommand,
      data: {
        id: "command-id",
        name: "start_quiz",
        options: [
          {
            name: "bankname",
            type: ApplicationCommandOptionType.String,
            value: bankName,
          },
        ],
        resolved: {},
        type: ApplicationCommandType.ChatInput,
      },
      guild_id: userId,
      channel_id: "channel-id",
      member: {
        user: {
          id: userId,
          username: "username",
          discriminator: "0001",
          avatar: "avatar-hash",
          global_name: userId,
        },
        roles: [],
        premium_since: null,
        permissions: "0",
        pending: false,
        mute: false,
        deaf: false,
        joined_at: "",
        flags: GuildMemberFlags.CompletedOnboarding,
      },
      token: "interaction-token",
      id: "interaction-id",
      application_id: "application-id",
    };
  }

  static generateStopQuizOptions(
    userId: string,
  ): APIChatInputApplicationCommandInteraction {
    return {
      app_permissions: "",
      authorizing_integration_owners: {},
      channel: { id: "channel-id", type: ChannelType.GuildVoice },
      entitlements: [],
      locale: Locale.EnglishUS,
      attachment_size_limit: 8388608,
      version: 1,
      type: InteractionType.ApplicationCommand,
      data: {
        id: "command-id",
        name: "stop_quiz",
        options: [],
        resolved: {},
        type: ApplicationCommandType.ChatInput,
      },
      guild_id: userId,
      channel_id: "channel-id",
      member: {
        user: {
          id: userId,
          username: "username",
          discriminator: "0001",
          avatar: "avatar-hash",
          global_name: userId,
        },
        roles: [],
        premium_since: null,
        permissions: "0",
        pending: false,
        mute: false,
        deaf: false,
        joined_at: "",
        flags: GuildMemberFlags.CompletedOnboarding,
      },
      token: "interaction-token",
      id: "interaction-id",
      application_id: "application-id",
    };
  }
}

export default InteractionGenerator;
