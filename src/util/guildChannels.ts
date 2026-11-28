import type { REST } from "@discordjs/rest";
import {
  type APIGuildChannel,
  type APIGuildStageVoiceChannel,
  type APIGuildVoiceChannel,
  type APINewsChannel,
  type APITextChannel,
  ChannelType,
  type RESTGetAPIGuildChannelsResult,
  Routes,
} from "discord-api-types/v10";

/**
 * Channels a quiz can be played in. Voice and stage channels count because each has its own text chat,
 * so players can answer in the chat beside the call.
 */
const QuizChannelTypes: ReadonlySet<ChannelType> = new Set([
  ChannelType.GuildText,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildVoice,
  ChannelType.GuildStageVoice,
]);

/** A channel a quiz can be played in; each of these has a name and a sorting position. */
export type QuizChannel = APITextChannel | APINewsChannel | APIGuildVoiceChannel | APIGuildStageVoiceChannel;

/**
 * Whether a guild channel can host a quiz.
 *
 * @param channel - The channel.
 * @returns True for text, announcement, voice and stage channels.
 */
export function isQuizChannel(channel: APIGuildChannel): channel is QuizChannel {
  return QuizChannelTypes.has(channel.type);
}

/**
 * Lists the guild's channels a quiz can be played in. Discord only returns the guild's own channels, so this is
 * also how a channel chosen on the website or in a schedule is checked to belong to the quizmaster's server.
 *
 * @param rest - The Discord REST client.
 * @param guildId - The guild.
 * @returns The quiz channels.
 */
export async function guildQuizChannels(rest: REST, guildId: string): Promise<QuizChannel[]> {
  const channels = (await rest.get(Routes.guildChannels(guildId))) as RESTGetAPIGuildChannelsResult;
  return channels.filter(isQuizChannel);
}
