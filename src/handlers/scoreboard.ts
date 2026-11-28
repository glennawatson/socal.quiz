import type { Scoreboard } from "./quizState.interfaces.ts";

/** One line of a leaderboard. */
export interface RankedScore {
  /** The Discord user ID. */
  userId: string;
  /** The user's points. */
  score: number;
  /** The 1-based standing; tied scores share a rank. */
  rank: number;
}

/**
 * Sorts a scoreboard from highest to lowest score, giving tied scores the same rank.
 *
 * @param scores - The scoreboard to rank.
 * @returns The ranked entries, highest first. Ties are ordered by user ID so the order is stable.
 */
export function rankScores(scores: Scoreboard): RankedScore[] {
  const sorted = Object.entries(scores).toSorted(
    ([userA, scoreA], [userB, scoreB]) => scoreB - scoreA || userA.localeCompare(userB),
  );

  let previousScore: number | undefined;
  let previousRank = 0;
  return sorted.map(([userId, score], index) => {
    const rank = score === previousScore ? previousRank : index + 1;
    previousScore = score;
    previousRank = rank;
    return { userId, score, rank };
  });
}

/**
 * Adds one scoreboard's points onto another.
 *
 * @param total - The running totals.
 * @param round - The points to add.
 * @returns A new scoreboard with every user from both inputs.
 */
export function addScores(total: Scoreboard, round: Scoreboard): Scoreboard {
  const result: Scoreboard = { ...total };
  for (const [userId, score] of Object.entries(round)) {
    result[userId] = (result[userId] ?? 0) + score;
  }
  return result;
}

/**
 * Picks the podium: everyone ranked first, second or third.
 *
 * @param scores - The scoreboard to rank.
 * @returns The ranked entries with a rank of 3 or better and at least one point.
 */
export function topThree(scores: Scoreboard): RankedScore[] {
  return rankScores(scores).filter((entry) => entry.rank <= 3 && entry.score > 0);
}

/**
 * Formats points with the right plural.
 *
 * @param score - The number of points.
 * @returns For example "1 point" or "3 points".
 */
export function formatPoints(score: number): string {
  return `${score} ${score === 1 ? "point" : "points"}`;
}
