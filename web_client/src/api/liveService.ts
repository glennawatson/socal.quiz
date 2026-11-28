import type {
  ChannelView,
  GameHistoryResponse,
  LeaderboardResponse,
  LiveControlRequest,
  LiveQuizView,
  StartQuizRequest,
} from "@shared/index";
import { apiFetch } from "./client";

/**
 * Builds a query string with the guild ID first.
 *
 * @param guildId - The guild.
 * @param params - Further parameters.
 * @returns The query string, starting with `?`.
 */
function query(guildId: string, params: Record<string, string> = {}): string {
  return `?${new URLSearchParams({ guildId, ...params }).toString()}`;
}

/**
 * Reads the quiz running in a channel.
 *
 * @param guildId - The guild.
 * @param channelId - The channel.
 * @returns The live quiz, or null when none is running.
 */
export async function getLiveQuiz(guildId: string, channelId: string): Promise<LiveQuizView | null> {
  return apiFetch<LiveQuizView | null>(`/api/getLiveQuiz${query(guildId, { channelId })}`);
}

/**
 * Sends a control to the quiz in a channel.
 *
 * @param guildId - The guild.
 * @param request - The channel and the control.
 * @returns A promise that resolves when the control is sent.
 */
export async function controlLiveQuiz(guildId: string, request: LiveControlRequest): Promise<void> {
  await apiFetch<string>(`/api/controlLiveQuiz${query(guildId)}`, { method: "POST", body: JSON.stringify(request) });
}

/**
 * Starts a quiz.
 *
 * @param guildId - The guild.
 * @param request - The bank, channel and options.
 * @returns The bot's message about the start.
 */
export async function startLiveQuiz(guildId: string, request: StartQuizRequest): Promise<string> {
  return apiFetch<string>(`/api/startLiveQuiz${query(guildId)}`, { method: "POST", body: JSON.stringify(request) });
}

/**
 * Lists the text channels a quiz can run in.
 *
 * @param guildId - The guild.
 * @returns The channels.
 */
export async function getGuildChannels(guildId: string): Promise<ChannelView[]> {
  return apiFetch<ChannelView[]>(`/api/getGuildChannels${query(guildId)}`);
}

/**
 * Lists recent games.
 *
 * @param guildId - The guild.
 * @returns The games, newest first, with the players' names.
 */
export async function getGameHistory(guildId: string): Promise<GameHistoryResponse> {
  return apiFetch<GameHistoryResponse>(`/api/getGameHistory${query(guildId)}`);
}

/**
 * Reads a leaderboard.
 *
 * @param guildId - The guild.
 * @param period - "all", "month" or "week".
 * @returns The top players, with their names.
 */
export async function getLeaderboard(guildId: string, period: string): Promise<LeaderboardResponse> {
  return apiFetch<LeaderboardResponse>(`/api/getLeaderboard${query(guildId, { period })}`);
}
