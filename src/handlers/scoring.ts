import { type Question, QuestionType } from "../question.interfaces.ts";
import type { ScoringRules } from "../quizConfig.interfaces.ts";

/** Points for a correct answer before multipliers and bonuses. */
export const BasePoints = 100;

/** The bonus per extra answer in a streak, and its cap. */
export const StreakStep = 10;
export const StreakCap = 50;

/** What one player did on one question. */
export interface PlayerAnswer {
  /** The player. */
  userId: string;
  /** The answer picked, for choice and true/false questions. */
  answerId?: string | undefined;
  /** The text typed, for typed, number and order questions. */
  text?: string | undefined;
  /** Whether the player wagered on this answer. */
  boosted?: boolean | undefined;
  /** Whether the player used the hint. */
  hintUsed?: boolean | undefined;
  /** How long after the question opened the answer came in. */
  elapsedMs: number;
}

/** The outcome of one question. */
export interface QuestionResult {
  /** Points earned (or lost, when a wager fails) per player. */
  points: Record<string, number>;
  /** Players who got it right. */
  correctUserIds: string[];
  /** Each player's streak of correct answers after this question. */
  streaks: Record<string, number>;
}

/**
 * Reduces text to what matters when comparing typed answers: lower case, no accents, no punctuation,
 * single spaces, and no leading "the", "a" or "an".
 *
 * @param text - The text.
 * @returns The comparable form.
 */
export function normalizeAnswer(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(the|a|an) /, "");
}

/**
 * Counts the single-character edits between two strings.
 *
 * @param a - The first string.
 * @param b - The second string.
 * @returns The Levenshtein distance.
 */
export function editDistance(a: string, b: string): number {
  // One row of the edit table at a time. The cells to the left and diagonally up-left are carried in variables,
  // so every value read is one this loop has already set.
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  let distance = b.length;
  for (let i = 0; i < a.length; i++) {
    let left = i + 1;
    let diagonal = i;
    const current = [left];
    for (const [j, up] of previous.slice(1).entries()) {
      left = Math.min(up + 1, left + 1, diagonal + (a.charAt(i) === b.charAt(j) ? 0 : 1));
      diagonal = up;
      current.push(left);
    }
    previous = current;
    distance = left;
  }
  return distance;
}

/**
 * Checks a typed answer against the accepted ones, allowing a typo for every five letters.
 *
 * @param typed - What the player typed.
 * @param accepted - The spellings that count.
 * @returns Whether it counts as right.
 */
export function matchesTypedAnswer(typed: string, accepted: readonly string[]): boolean {
  const guess = normalizeAnswer(typed);
  if (guess === "") return false;
  return accepted.some((answer) => {
    const target = normalizeAnswer(answer);
    return target !== "" && editDistance(guess, target) <= Math.floor(target.length / 5);
  });
}

/**
 * Reads a number guess, accepting commas as thousands separators.
 *
 * @param text - What the player typed.
 * @returns The number, or undefined if it is not one.
 */
export function parseNumberGuess(text: string | undefined): number | undefined {
  const cleaned = (text ?? "").replace(/,/g, "").trim();
  if (cleaned === "") return undefined;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : undefined;
}

/**
 * Turns an order guess like "B, C, A" into answer IDs, using the letters as shown to players.
 *
 * @param text - What the player typed.
 * @param displayOrder - The answer IDs in the order players saw them.
 * @returns The guessed order of answer IDs.
 */
export function parseOrderGuess(text: string | undefined, displayOrder: readonly string[]): string[] {
  const letters = (text ?? "").toUpperCase().replace(/[^A-Z]/g, "");
  // Only A to Z are left, so each UTF-16 unit is one letter.
  return Array.from({ length: letters.length }, (_, i) => displayOrder[letters.charCodeAt(i) - 65] ?? "");
}

/**
 * Decides who got a question right. A number question with nobody inside the tolerance goes to the closest guesses.
 *
 * @param question - The question.
 * @param answers - Each player's answer.
 * @param displayOrder - For an order question, the answer IDs as shown.
 * @returns The players who got it right.
 */
export function judgeQuestion(
  question: Question,
  answers: readonly PlayerAnswer[],
  displayOrder: readonly string[] = [],
): string[] {
  switch (question.type ?? QuestionType.Choice) {
    case QuestionType.Typed: {
      const accepted = question.acceptedAnswers ?? question.answers.map((a) => a.answer);
      return answers.filter((a) => matchesTypedAnswer(a.text ?? "", accepted)).map((a) => a.userId);
    }
    case QuestionType.Number: {
      const target = question.numericAnswer ?? 0;
      const guesses = answers
        .map((a) => ({ userId: a.userId, off: Math.abs((parseNumberGuess(a.text) ?? Number.NaN) - target) }))
        .filter((g) => !Number.isNaN(g.off));
      const close = guesses.filter((g) => g.off <= (question.tolerance ?? 0));
      if (close.length > 0) return close.map((g) => g.userId);
      const closest = Math.min(...guesses.map((g) => g.off));
      return guesses.filter((g) => g.off === closest).map((g) => g.userId);
    }
    case QuestionType.Order: {
      const correct = question.answers.map((a) => a.answerId).join("|");
      return answers.filter((a) => parseOrderGuess(a.text, displayOrder).join("|") === correct).map((a) => a.userId);
    }
    case QuestionType.Choice:
    case QuestionType.TrueFalse:
      return answers.filter((a) => a.answerId === question.correctAnswerId).map((a) => a.userId);
  }
}

/** The inputs to {@link scoreQuestion}. */
export interface ScoreOptions {
  question: Question;
  answers: readonly PlayerAnswer[];
  timeLimitMs: number;
  rules: ScoringRules;
  /** The round's points multiplier. */
  multiplier: number;
  /** Each player's streak before this question. */
  streaks: Readonly<Record<string, number>>;
  /** For an order question, the answer IDs as shown. */
  displayOrder?: readonly string[] | undefined;
}

/**
 * Scores one question. A correct answer is worth {@link BasePoints} times the question's and round's multipliers,
 * scaled from full to half points by speed when the speed bonus is on, halved by a hint, raised by half by a wager,
 * plus the streak bonus. A wrong wager loses half the question's points.
 *
 * @param options - The question, answers and rules.
 * @returns Points, who was right, and the new streaks.
 */
export function scoreQuestion(options: ScoreOptions): QuestionResult {
  const { question, answers, timeLimitMs, rules, multiplier, streaks, displayOrder } = options;
  const worth = BasePoints * (question.points ?? 1) * multiplier;
  const correct = new Set(judgeQuestion(question, answers, displayOrder));
  const points: Record<string, number> = {};
  const nextStreaks: Record<string, number> = { ...streaks };

  for (const answer of answers) {
    const isCorrect = correct.has(answer.userId);
    const streak = isCorrect ? (streaks[answer.userId] ?? 0) + 1 : 0;
    nextStreaks[answer.userId] = streak;

    if (!isCorrect) {
      points[answer.userId] = rules.confidence && answer.boosted ? -Math.round(worth / 2) : 0;
      continue;
    }

    const speed = rules.speedBonus ? 1 - Math.min(Math.max(answer.elapsedMs / timeLimitMs, 0), 1) / 2 : 1;
    let earned = worth * speed;
    if (answer.hintUsed) earned /= 2;
    if (rules.confidence && answer.boosted) earned *= 1.5;
    const streakBonus = rules.streakBonus && streak > 1 ? Math.min((streak - 1) * StreakStep, StreakCap) : 0;
    points[answer.userId] = Math.round(earned) + streakBonus;
  }

  // Players who did not answer lose their streak.
  for (const userId of Object.keys(streaks)) {
    if (!answers.some((a) => a.userId === userId)) nextStreaks[userId] = 0;
  }

  return { points, correctUserIds: [...correct], streaks: nextStreaks };
}
