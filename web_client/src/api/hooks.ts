import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { UseMutationResult, UseQueryResult } from "@tanstack/react-query";
import type { GuildQuizConfig, QuestionBankView, QuestionBankRequestBody, UpsertResult } from "@shared/index";
import {
  deleteQuestionBank,
  getGuilds,
  getQuestionBank,
  getQuestionBankNames,
  upsertQuestionBank,
} from "./questionService";
import type { Guild } from "./questionService";
import { getGuildConfig, getGuildRoles, upsertGuildConfig } from "./configService";
import type {
  ChannelView,
  GameHistoryResponse,
  GuildRolesResponse,
  LeaderboardResponse,
  LiveControlRequest,
  LiveQuizView,
  StartQuizRequest,
} from "@shared/index";
import {
  controlLiveQuiz,
  getGameHistory,
  getGuildChannels,
  getLeaderboard,
  getLiveQuiz,
  startLiveQuiz,
} from "./liveService";

/** How often the control panel refreshes while a quiz runs. */
const LiveRefreshMs = 2000;

/**
 * Fetches the guild's text channels.
 *
 * @param guildId - The guild.
 * @returns The channels.
 */
export function useGuildChannels(guildId: string): UseQueryResult<ChannelView[]> {
  return useQuery({ queryKey: ["guildChannels", guildId], queryFn: () => getGuildChannels(guildId), enabled: !!guildId });
}

/**
 * Watches the quiz in a channel, refreshing every two seconds while the page is open.
 *
 * @param guildId - The guild.
 * @param channelId - The channel, or empty for none.
 * @returns The live quiz, or null when none is running.
 */
export function useLiveQuiz(guildId: string, channelId: string): UseQueryResult<LiveQuizView | null> {
  return useQuery({
    queryKey: ["liveQuiz", guildId, channelId],
    queryFn: () => getLiveQuiz(guildId, channelId),
    enabled: !!guildId && !!channelId,
    refetchInterval: LiveRefreshMs,
    staleTime: 0,
  });
}

/**
 * Sends controls to a running quiz, refreshing its status after each.
 *
 * @param guildId - The guild.
 * @returns The mutation.
 */
export function useControlLiveQuiz(guildId: string): UseMutationResult<void, Error, LiveControlRequest> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: LiveControlRequest) => controlLiveQuiz(guildId, request),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["liveQuiz", guildId] }),
  });
}

/**
 * Starts a quiz from the web.
 *
 * @param guildId - The guild.
 * @returns The mutation, which resolves to the bot's message.
 */
export function useStartLiveQuiz(guildId: string): UseMutationResult<string, Error, StartQuizRequest> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: StartQuizRequest) => startLiveQuiz(guildId, request),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["liveQuiz", guildId] }),
  });
}

/**
 * Fetches the guild's recent games.
 *
 * @param guildId - The guild.
 * @returns The games, newest first.
 */
export function useGameHistory(guildId: string): UseQueryResult<GameHistoryResponse> {
  return useQuery({ queryKey: ["gameHistory", guildId], queryFn: () => getGameHistory(guildId), enabled: !!guildId });
}

/**
 * Fetches a leaderboard.
 *
 * @param guildId - The guild.
 * @param period - "all", "month" or "week".
 * @returns The top players.
 */
export function useLeaderboard(guildId: string, period: string): UseQueryResult<LeaderboardResponse> {
  return useQuery({
    queryKey: ["leaderboard", guildId, period],
    queryFn: () => getLeaderboard(guildId, period),
    enabled: !!guildId,
  });
}

/**
 * Fetches the guild's Discord roles for the quizmaster role picker.
 *
 * @param guildId - The guild to list roles for.
 * @returns A TanStack Query result containing the roles and whether the user may change the role.
 */
export function useGuildRoles(guildId: string): UseQueryResult<GuildRolesResponse> {
  return useQuery({
    queryKey: ["guildRoles", guildId],
    queryFn: () => getGuildRoles(guildId),
    enabled: !!guildId,
  });
}

/**
 * Fetches the list of guilds the authenticated user belongs to.
 *
 * @returns A TanStack Query result containing the guilds array.
 */
export function useGuilds(): UseQueryResult<Guild[]> {
  return useQuery({
    queryKey: ["guilds"],
    queryFn: getGuilds,
  });
}

/**
 * Fetches question bank names for a given guild.
 *
 * @param guildId - The guild to fetch bank names for.
 * @returns A TanStack Query result containing the bank name strings.
 */
export function useQuestionBankNames(guildId: string): UseQueryResult<string[]> {
  return useQuery({
    queryKey: ["questionBankNames", guildId],
    queryFn: () => getQuestionBankNames(guildId),
    enabled: !!guildId,
  });
}

/**
 * Fetches a single question bank by guild and bank name.
 *
 * @param guildId - The guild that owns the question bank.
 * @param bankName - The name of the question bank to fetch.
 * @returns A TanStack Query result containing the question bank.
 */
export function useQuestionBank(guildId: string, bankName: string): UseQueryResult<QuestionBankView> {
  return useQuery({
    queryKey: ["questionBank", guildId, bankName],
    queryFn: () => getQuestionBank(guildId, bankName),
    enabled: !!guildId && !!bankName,
  });
}

/**
 * Provides a mutation to create or update a question bank.
 *
 * @param guildId - The guild to upsert the question bank in.
 * @returns A TanStack mutation result for upserting question banks.
 */
export function useUpsertQuestionBank(guildId: string): UseMutationResult<UpsertResult[], Error, QuestionBankRequestBody> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: QuestionBankRequestBody) =>
      upsertQuestionBank(guildId, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["questionBankNames", guildId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["questionBank", guildId],
      });
    },
  });
}

/**
 * Provides a mutation to delete a question bank.
 *
 * @param guildId - The guild that owns the question bank.
 * @returns A TanStack mutation result for deleting question banks.
 */
export function useDeleteQuestionBank(guildId: string): UseMutationResult<undefined, Error, string> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (bankName: string) => deleteQuestionBank(guildId, bankName),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["questionBankNames", guildId],
      });
    },
  });
}

/**
 * Fetches the guild quiz configuration for a given scope.
 *
 * @param guildId - The guild to fetch the config for.
 * @param scope - The config scope (defaults to "default").
 * @returns A TanStack Query result containing the guild config.
 */
export function useGuildConfig(guildId: string, scope = "default"): UseQueryResult<GuildQuizConfig | null> {
  return useQuery({
    queryKey: ["guildConfig", guildId, scope],
    queryFn: () => getGuildConfig(guildId, scope),
    // A new bank has no name yet, so there is no bank config to load.
    enabled: !!guildId && !!scope,
  });
}

/**
 * Provides a mutation to create or update guild quiz configuration.
 *
 * @param guildId - The guild to upsert the config for.
 * @returns A TanStack mutation result for upserting guild config.
 */
export function useUpsertGuildConfig(guildId: string): UseMutationResult<undefined, Error, GuildQuizConfig> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (config: GuildQuizConfig) =>
      upsertGuildConfig(guildId, config),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["guildConfig", guildId],
      });
    },
  });
}
