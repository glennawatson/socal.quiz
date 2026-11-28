import type { PlayerStats } from "../util/playerStatsStorage.ts";

/** What a player did in the game just finished, beyond their running totals. */
export interface GameFacts {
  /** Their rank in this game (1 is first). */
  rank: number;
  /** Their longest streak of correct answers this game. */
  bestStreak: number;
  /** Perfect rounds this game. */
  perfectRounds: number;
  /** Their fastest correct answer this game, in milliseconds. */
  fastestCorrectMs: number | undefined;
}

/** An achievement players can earn. */
export interface Achievement {
  id: string;
  emoji: string;
  name: string;
  description: string;
  /** Whether the player has earned it, given their all-time totals (already including this game) and the game. */
  earned: (stats: PlayerStats, game: GameFacts) => boolean;
}

/** Every achievement, in the order they are shown. */
export const Achievements: readonly Achievement[] = [
  { id: "first-win", emoji: "🏆", name: "First victory", description: "Win a quiz", earned: (s) => s.wins >= 1 },
  { id: "hat-trick", emoji: "🎩", name: "Hat trick", description: "Win 3 quizzes", earned: (s) => s.wins >= 3 },
  { id: "champion", emoji: "👑", name: "Champion", description: "Win 10 quizzes", earned: (s) => s.wins >= 10 },
  { id: "podium", emoji: "🥉", name: "On the podium", description: "Finish in the top 3", earned: (_, g) => g.rank <= 3 },
  { id: "regular", emoji: "📅", name: "Regular", description: "Play 10 quizzes", earned: (s) => s.games >= 10 },
  { id: "veteran", emoji: "🎖️", name: "Veteran", description: "Play 50 quizzes", earned: (s) => s.games >= 50 },
  { id: "on-fire", emoji: "🔥", name: "On fire", description: "Get 5 right in a row", earned: (_, g) => g.bestStreak >= 5 },
  {
    id: "unstoppable",
    emoji: "⚡",
    name: "Unstoppable",
    description: "Get 10 right in a row",
    earned: (_, g) => g.bestStreak >= 10,
  },
  {
    id: "perfect-round",
    emoji: "💯",
    name: "Perfect round",
    description: "Get every question in a round right",
    earned: (_, g) => g.perfectRounds >= 1,
  },
  {
    id: "speed-demon",
    emoji: "🏎️",
    name: "Speed demon",
    description: "Answer correctly within 2 seconds",
    earned: (_, g) => g.fastestCorrectMs !== undefined && g.fastestCorrectMs < 2000,
  },
  { id: "century", emoji: "🎯", name: "Century", description: "Get 100 answers right", earned: (s) => s.correct >= 100 },
];

/**
 * Finds the achievements a player has just earned.
 *
 * @param stats - The player's all-time totals, already including this game, with their earned achievements.
 * @param game - What they did this game.
 * @returns Achievements earned now and not before.
 */
export function newAchievements(stats: PlayerStats, game: GameFacts): Achievement[] {
  return Achievements.filter((a) => !stats.achievements.includes(a.id) && a.earned(stats, game));
}
