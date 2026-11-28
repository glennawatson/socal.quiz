import { FormatLives } from "../quizConfig.interfaces.ts";
import type { QuizState } from "./quizState.interfaces.ts";

/** The fixes a quizmaster can make to a player in a running game. */
export const CorrectionKind = {
  /** Add points to the player's game total; negative points take them away. */
  Add: "add",
  /** Set the player's game total to exactly this many points. */
  Set: "set",
  /** Bring a knocked-out player back in, with one life left. */
  Revive: "revive",
  /** Take the player out of the game: no score, no stats, and no more answers. */
  Remove: "remove",
} as const;

/** Union of the correction kinds. */
export type CorrectionKind = (typeof CorrectionKind)[keyof typeof CorrectionKind];

/** A quizmaster's fix to one player, raised on the quiz orchestration. */
export interface PlayerCorrection {
  /** The player. */
  userId: string;
  /** What to do. */
  kind: CorrectionKind;
  /** The points to add, or the total to set; unused by revive and remove. */
  points: number;
}

/**
 * Type guard that validates an unknown value is a {@link PlayerCorrection}.
 *
 * @param value - The value to check.
 * @returns True for an object with a player, a known kind and a finite number of points.
 */
export function isPlayerCorrection(value: unknown): value is PlayerCorrection {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<PlayerCorrection>;
  return (
    typeof candidate.userId === "string" &&
    Object.values(CorrectionKind).some((kind) => kind === candidate.kind) &&
    Number.isFinite(candidate.points)
  );
}

/**
 * Applies a quizmaster's fix to the game. The game total shown is the totals plus the round so far, so setting a
 * total takes the round's points into account. Removing a player also drops their answer to the open question.
 *
 * @param quiz - The quiz state, updated in place.
 * @param correction - The fix.
 */
export function applyCorrection(quiz: QuizState, correction: PlayerCorrection): void {
  const { userId, points } = correction;
  switch (correction.kind) {
    case CorrectionKind.Add:
      quiz.totalScores[userId] = (quiz.totalScores[userId] ?? 0) + points;
      break;
    case CorrectionKind.Set:
      quiz.totalScores[userId] = points - (quiz.roundScores[userId] ?? 0);
      break;
    case CorrectionKind.Revive: {
      quiz.eliminated = quiz.eliminated.filter((id) => id !== userId);
      const lives = FormatLives[quiz.format];
      if (lives !== undefined) (quiz.livesLost ??= {})[userId] = lives - 1;
      break;
    }
    case CorrectionKind.Remove: {
      const { [userId]: _total, ...totals } = quiz.totalScores;
      const { [userId]: _round, ...round } = quiz.roundScores;
      // Off their team too, or they would drag its average down with no points.
      const { [userId]: _team, ...teams } = quiz.teams;
      quiz.totalScores = totals;
      quiz.roundScores = round;
      quiz.teams = teams;
      quiz.players = quiz.players.filter((id) => id !== userId);
      quiz.answers = quiz.answers.filter((answer) => answer.userId !== userId);
      quiz.answeredUsersForQuestion = quiz.answeredUsersForQuestion.filter((id) => id !== userId);
      // Knocked out, so any later answer is ignored.
      if (!quiz.eliminated.includes(userId)) quiz.eliminated.push(userId);
      break;
    }
  }
}
