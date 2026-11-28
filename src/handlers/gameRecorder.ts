import { Temporal } from "temporal-polyfill";
import { ComponentType, MessageFlags, Routes } from "discord-api-types/v10";
import { Config } from "../util/config.ts";
import { AllTime, applyStatsChange, type PlayerStats, periodsFor } from "../util/playerStatsStorage.ts";
import type { PlayerStatsChange } from "../../shared/history.interfaces.ts";
import { DefaultConfigScope } from "../util/guildQuizConfigStorage.ts";
import { type Achievement, newAchievements } from "./achievements.ts";
import type { QuizState } from "./quizState.interfaces.ts";
import { finalStandings } from "./quizProgress.ts";
import { t } from "./i18n.ts";
import { fitLines, MaxV2Text } from "./quizMessages.ts";

/** The rank given to players who scored nothing. */
const Unplaced = Number.MAX_SAFE_INTEGER;

/**
 * Works out what one game adds to a player's totals.
 *
 * @param quiz - The finished game.
 * @param userId - The player.
 * @param rank - Their rank this game.
 * @returns The change to their totals.
 */
export function gameStatsChange(quiz: QuizState, userId: string, rank: number): PlayerStatsChange {
  return {
    points: quiz.totalScores[userId] ?? 0,
    games: 1,
    wins: rank === 1 ? 1 : 0,
    podiums: rank <= 3 ? 1 : 0,
    correct: quiz.correctCounts[userId] ?? 0,
    answered: quiz.answeredCounts[userId] ?? 0,
    perfectRounds: quiz.perfectRounds[userId] ?? 0,
  };
}

/**
 * Adds one game to a player's totals.
 *
 * @param stats - The totals so far.
 * @param quiz - The finished game.
 * @param userId - The player.
 * @param change - What the game adds, from {@link gameStatsChange}.
 * @returns The new totals.
 */
export function addGameToStats(stats: PlayerStats, quiz: QuizState, userId: string, change: PlayerStatsChange): PlayerStats {
  return {
    ...applyStatsChange(stats, change, 1),
    bestStreak: Math.max(stats.bestStreak, quiz.bestStreaks[userId] ?? 0),
  };
}

/**
 * Names a game the same way however often it is recorded: the channel and the moment it started.
 *
 * @param quiz - The game.
 * @returns The game's ID.
 */
export function gameIdFor(quiz: QuizState): string {
  return `${quiz.channelId}-${Temporal.Instant.from(quiz.startedAt).epochMilliseconds}`;
}

/**
 * Saves a finished game: every player's totals for all time, the month and the week, newly earned achievements
 * (announced in the channel), the game's history entry, and the winner role. Durable Functions can run this more
 * than once, so it is safe to repeat: each stats row records the game's ID and skips it a second time, and the
 * history row has a fixed key.
 *
 * @param quiz - The finished game.
 * @returns A promise that resolves when everything is saved.
 */
export async function recordGame(quiz: QuizState): Promise<void> {
  const standings = finalStandings(quiz);
  // Players who never scored do not place, so they cannot win or reach the podium in a small game.
  const rankOf = new Map(standings.filter((entry) => entry.score > 0).map((entry) => [entry.userId, entry.rank]));
  const players = [...new Set([...quiz.players, ...Object.keys(quiz.totalScores)])];
  const { month, week } = periodsFor(Temporal.Instant.from(quiz.startedAt));
  const gameId = gameIdFor(quiz);
  const earned: { userId: string; achievement: Achievement }[] = [];
  const statsChanges: Record<string, PlayerStatsChange> = {};

  for (const userId of players) {
    const rank = rankOf.get(userId) ?? Unplaced;
    const change = gameStatsChange(quiz, userId, rank);
    statsChanges[userId] = change;
    for (const period of [AllTime, month, week]) {
      // Worked out inside the update, which reruns if another write changed the row first.
      let fresh: Achievement[] = [];
      const { changed } = await Config.playerStatsStorage.update(
        quiz.guildId,
        period,
        userId,
        (before) => {
          const after = addGameToStats(before, quiz, userId, change);
          if (period !== AllTime) return after;
          fresh = newAchievements(after, {
            rank,
            bestStreak: quiz.bestStreaks[userId] ?? 0,
            perfectRounds: quiz.perfectRounds[userId] ?? 0,
            fastestCorrectMs: quiz.fastestCorrectMs[userId],
          });
          return { ...after, achievements: [...after.achievements, ...fresh.map((a) => a.id)] };
        },
        gameId,
      );
      if (changed) earned.push(...fresh.map((achievement) => ({ userId, achievement })));
    }
  }

  const winners = standings.filter((entry) => entry.rank === 1 && entry.score > 0).map((entry) => entry.userId);
  await Config.gameHistoryStorage.add({
    gameId,
    guildId: quiz.guildId,
    bankName: quiz.bankName,
    channelId: quiz.channelId,
    startedAt: quiz.startedAt,
    // The orchestrator sets the end time, so a rerun writes the same history row; older games did not have one.
    endedAt: quiz.endedAt ?? Temporal.Now.instant().toString(),
    playerCount: players.length,
    winners,
    scores: quiz.totalScores,
    questionStats: quiz.questionStats,
    statsChanges,
  });

  if (earned.length > 0) {
    try {
      await announceAchievements(quiz, earned);
    } catch (error) {
      // The game is saved; a missed announcement must not make the step fail and run again.
      console.error(`Could not announce achievements in channel ${quiz.channelId}: ${String(error)}`);
    }
  }

  await passWinnerRole(quiz.guildId, winners);
}

/**
 * Posts the achievements players earned this game.
 *
 * @param quiz - The finished game.
 * @param earned - Who earned what.
 * @returns A promise that resolves when the message is posted.
 */
async function announceAchievements(quiz: QuizState, earned: { userId: string; achievement: Achievement }[]): Promise<void> {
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
