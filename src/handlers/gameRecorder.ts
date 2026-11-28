import { randomUUID } from "node:crypto";
import { Temporal } from "temporal-polyfill";
import { ComponentType, MessageFlags, Routes } from "discord-api-types/v10";
import { Config } from "../util/config.ts";
import { AllTime, type PlayerStats, periodsFor } from "../util/playerStatsStorage.ts";
import { DefaultConfigScope } from "../util/guildQuizConfigStorage.ts";
import { type Achievement, newAchievements } from "./achievements.ts";
import type { QuizState } from "./quizState.interfaces.ts";
import { rankScores } from "./scoreboard.ts";
import { t } from "./i18n.ts";
import { fitLines, MaxV2Text } from "./quizMessages.ts";

/** The rank given to players who scored nothing. */
const Unplaced = Number.MAX_SAFE_INTEGER;

/**
 * Adds one game to a player's totals.
 *
 * @param stats - The totals so far.
 * @param quiz - The finished game.
 * @param userId - The player.
 * @param rank - Their rank this game.
 * @returns The new totals.
 */
export function addGameToStats(stats: PlayerStats, quiz: QuizState, userId: string, rank: number): PlayerStats {
  return {
    ...stats,
    points: stats.points + (quiz.totalScores[userId] ?? 0),
    games: stats.games + 1,
    wins: stats.wins + (rank === 1 ? 1 : 0),
    podiums: stats.podiums + (rank <= 3 ? 1 : 0),
    correct: stats.correct + (quiz.correctCounts[userId] ?? 0),
    answered: stats.answered + (quiz.answeredCounts[userId] ?? 0),
    bestStreak: Math.max(stats.bestStreak, quiz.bestStreaks[userId] ?? 0),
    perfectRounds: stats.perfectRounds + (quiz.perfectRounds[userId] ?? 0),
  };
}

/**
 * Saves a finished game: every player's totals for all time, the month and the week, newly earned achievements
 * (announced in the channel), the game's history entry, and the winner role.
 *
 * @param quiz - The finished game.
 * @returns A promise that resolves when everything is saved.
 */
export async function recordGame(quiz: QuizState): Promise<void> {
  const ranked = rankScores(quiz.totalScores);
  const rankOf = new Map(ranked.map((entry) => [entry.userId, entry.rank]));
  const players = [...new Set([...quiz.players, ...Object.keys(quiz.totalScores)])];
  const { month, week } = periodsFor(Temporal.Instant.from(quiz.startedAt));
  const earned: { userId: string; achievement: Achievement }[] = [];

  for (const userId of players) {
    // Players who never scored do not place, so they cannot win or reach the podium in a small game.
    const rank = (quiz.totalScores[userId] ?? 0) > 0 ? (rankOf.get(userId) ?? Unplaced) : Unplaced;
    for (const period of [AllTime, month, week]) {
      const before = await Config.playerStatsStorage.get(quiz.guildId, period, userId);
      const after = addGameToStats(before, quiz, userId, rank);
      if (period === AllTime) {
        const fresh = newAchievements(after, {
          rank,
          bestStreak: quiz.bestStreaks[userId] ?? 0,
          perfectRounds: quiz.perfectRounds[userId] ?? 0,
          fastestCorrectMs: quiz.fastestCorrectMs[userId],
        });
        after.achievements = [...after.achievements, ...fresh.map((a) => a.id)];
        earned.push(...fresh.map((achievement) => ({ userId, achievement })));
      }
      await Config.playerStatsStorage.save(quiz.guildId, after);
    }
  }

  const winners = ranked.filter((entry) => entry.rank === 1 && entry.score > 0).map((entry) => entry.userId);
  await Config.gameHistoryStorage.add({
    gameId: randomUUID(),
    guildId: quiz.guildId,
    bankName: quiz.bankName,
    channelId: quiz.channelId,
    startedAt: quiz.startedAt,
    endedAt: Temporal.Now.instant().toString(),
    playerCount: players.length,
    winners,
    scores: quiz.totalScores,
    questionStats: quiz.questionStats,
  });

  if (earned.length > 0) {
    const lines = earned.map(({ userId, achievement }) => `${achievement.emoji} <@${userId}> — **${achievement.name}**: ${achievement.description}`);
    const title = `## ${t(quiz.locale, "achievementsTitle")}`;
    // A big game can earn more achievements than one Components V2 message can hold.
    const body = fitLines(lines, MaxV2Text - title.length, (count) => t(quiz.locale, "andMore", { count }));
    await Config.rest.post(Routes.channelMessages(quiz.channelId), {
      body: {
        flags: MessageFlags.IsComponentsV2,
        components: [
          {
            type: ComponentType.Container,
            accent_color: 0xf5b83d,
            components: [
              { type: ComponentType.TextDisplay, content: title },
              { type: ComponentType.TextDisplay, content: body },
            ],
          },
        ],
        // Discord accepts at most 100 user IDs here.
        allowed_mentions: { users: [...new Set(earned.map((e) => e.userId))].slice(0, 100) },
      },
    });
  }

  await passWinnerRole(quiz.guildId, winners);
}

/**
 * Gives the guild's winner role to this game's winners and takes it from the previous ones.
 *
 * @param guildId - The guild.
 * @param winners - This game's winners.
 * @returns A promise that resolves when the roles are updated.
 */
export async function passWinnerRole(guildId: string, winners: string[]): Promise<void> {
  const config = await Config.guildQuizConfigStorage.getConfig(guildId, DefaultConfigScope);
  const roleId = config?.winnerRoleId;
  if (!config || !roleId || winners.length === 0) return;

  const previous = new Set(config.lastWinnerUserIds).difference(new Set(winners));
  try {
    for (const userId of previous) {
      await Config.rest.delete(Routes.guildMemberRole(guildId, userId, roleId), { reason: "Quiz champion handed on" });
    }
    for (const userId of winners) {
      await Config.rest.put(Routes.guildMemberRole(guildId, userId, roleId), { reason: "Won the quiz" });
    }
    await Config.guildQuizConfigStorage.upsertConfig({ ...config, lastWinnerUserIds: winners });
  } catch (error) {
    // The bot needs Manage Roles, ranked above the winner role; the game itself is already saved.
    console.error(`Could not update the winner role in guild ${guildId}: ${String(error)}`);
  }
}
