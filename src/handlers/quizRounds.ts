import { type Question, QuestionType } from "../question.interfaces.js";
import type { QuizRoundConfig } from "../quizConfig.interfaces.js";
import type { QuizRound } from "./quizState.interfaces.js";

/** The result of reading a question selection such as "1,3,5-7". */
export type QuestionSelectionResult =
  | { ok: true; questionNumbers: number[] }
  | { ok: false; error: string };

/**
 * Reads a quizmaster's question selection: 1-based question numbers and ranges, separated by commas.
 *
 * @param selection - For example "1,3,5-7".
 * @param questionCount - How many questions the bank has.
 * @returns The selected question numbers in the order given, without repeats, or why the selection is invalid.
 */
export function parseQuestionSelection(selection: string, questionCount: number): QuestionSelectionResult {
  const numbers: number[] = [];
  for (const part of selection.split(",").map((p) => p.trim()).filter((p) => p !== "")) {
    const range = /^(\d+)\s*-\s*(\d+)$/.exec(part);
    const single = /^\d+$/.exec(part);
    let start: number;
    let end: number;
    if (range?.[1] && range[2]) {
      start = Number(range[1]);
      end = Number(range[2]);
    } else if (single) {
      start = Number(part);
      end = start;
    } else {
      return { ok: false, error: `"${part}" is not a question number or range like 2-5.` };
    }

    if (start < 1 || end > questionCount || start > end) {
      return {
        ok: false,
        error: `"${part}" is outside the bank, which has questions 1 to ${questionCount}.`,
      };
    }

    for (let n = start; n <= end; n++) {
      numbers.push(n);
    }
  }

  if (numbers.length === 0) {
    return { ok: false, error: "Select at least one question, for example 1,3,5-7." };
  }

  return { ok: true, questionNumbers: [...new Set(numbers)] };
}

/**
 * Shuffles a copy of a list (Fisher–Yates).
 *
 * @param items - The list.
 * @param random - Returns a number in [0, 1); injectable for tests.
 * @returns The shuffled copy.
 */
export function shuffle<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const a = result[i];
    const b = result[j];
    if (a !== undefined && b !== undefined) {
      result[i] = b;
      result[j] = a;
    }
  }
  return result;
}

/** Options for {@link buildRounds}. */
export interface BuildRoundsOptions {
  /** Every question in the bank, in bank order. */
  questions: Question[];
  /** The bank's configured rounds. Empty plays the bank as one round. */
  roundConfigs: QuizRoundConfig[];
  /** 1-based question numbers the quizmaster picked. When set, they are played as a single round. */
  selectedQuestionNumbers?: number[] | undefined;
  /** 1-based round number to play on its own. */
  onlyRound?: number | undefined;
  /** Only play questions with this tag. */
  tag?: string | undefined;
  /** Play this many random questions as a single round. */
  randomCount?: number | undefined;
  /** Shuffle the order of the questions within each round. */
  shuffleQuestions?: boolean | undefined;
  /** The bank name, used to name a single round. */
  bankName: string;
  /** Returns a number in [0, 1); injectable for tests. */
  random?: (() => number) | undefined;
}

/** The result of {@link buildRounds}. */
export type BuildRoundsResult =
  | { ok: true; rounds: QuizRound[]; spareQuestions: Question[] }
  | { ok: false; error: string };

/**
 * Works out the rounds to play from the bank, its round setup and the quizmaster's choices, and which questions
 * are left over for a tie-breaker.
 *
 * @param options - The bank questions, round setup and selection.
 * @returns The rounds to play and the spare questions, or why they could not be built.
 */
export function buildRounds(options: BuildRoundsOptions): BuildRoundsResult {
  const { roundConfigs, selectedQuestionNumbers, onlyRound, tag, randomCount, shuffleQuestions, bankName } = options;
  const random = options.random ?? Math.random;
  const wanted = tag?.trim().toLowerCase();
  const questions = wanted
    ? options.questions.filter((q) => q.tags?.some((t) => t.toLowerCase() === wanted))
    : options.questions;
  if (wanted && questions.length === 0) {
    return { ok: false, error: `No questions in ${bankName} are tagged "${tag}".` };
  }

  let rounds: QuizRound[];
  if (selectedQuestionNumbers) {
    const selected = selectedQuestionNumbers
      .map((n) => options.questions[n - 1])
      .filter((q): q is Question => q !== undefined);
    rounds = [{ name: bankName, questions: selected }];
  } else if (randomCount !== undefined) {
    rounds = [{ name: bankName, questions: shuffle(questions, random).slice(0, Math.max(1, randomCount)) }];
  } else {
    const byId = new Map(questions.map((q) => [q.questionId, q]));
    const configured: QuizRound[] =
      roundConfigs.length === 0 || wanted
        ? [{ name: bankName, questions }]
        : roundConfigs.map((config) => ({
            name: config.name,
            questionTimeMs: config.questionTimeMs,
            pointsMultiplier: config.pointsMultiplier,
            questions: config.questionIds.map((id) => byId.get(id)).filter((q): q is Question => q !== undefined),
          }));

    if (onlyRound !== undefined) {
      const round = configured[onlyRound - 1];
      if (!round) {
        return { ok: false, error: `Round ${onlyRound} does not exist; this bank has ${configured.length}.` };
      }
      if (round.questions.length === 0) {
        return { ok: false, error: `Round ${onlyRound} (${round.name}) has no questions.` };
      }
      rounds = [round];
    } else {
      rounds = configured.filter((round) => round.questions.length > 0);
      if (rounds.length === 0) {
        return { ok: false, error: "None of this bank's rounds have any questions." };
      }
    }
  }

  if (shuffleQuestions) {
    rounds = rounds.map((round) => ({ ...round, questions: shuffle(round.questions, random) }));
  }

  const used = new Set(rounds.flatMap((round) => round.questions.map((q) => q.questionId)));
  const spareQuestions = options.questions.filter((q) => !used.has(q.questionId) && q.question.trim() !== "");
  return { ok: true, rounds, spareQuestions };
}

/**
 * Shuffles each choice question's answers, and for each order question picks the shuffled order players see.
 *
 * @param rounds - The rounds, whose questions are copied rather than changed.
 * @param shuffleAnswers - Whether to shuffle choice answers.
 * @param random - Returns a number in [0, 1); injectable for tests.
 * @returns The rounds with shuffled answers, and the display order of each order question.
 */
export function prepareAnswers(
  rounds: QuizRound[],
  shuffleAnswers: boolean,
  random: () => number = Math.random,
): { rounds: QuizRound[]; displayOrders: Record<string, string[]> } {
  const displayOrders: Record<string, string[]> = {};
  const prepared = rounds.map((round) => ({
    ...round,
    questions: round.questions.map((question) => {
      const type = question.type ?? QuestionType.Choice;
      if (type === QuestionType.Order) {
        // Keep shuffling until the shown order differs from the answer, so the question is never solved as shown.
        let order = shuffle(question.answers, random).map((a) => a.answerId);
        for (let attempt = 0; attempt < 5 && order.join() === question.answers.map((a) => a.answerId).join(); attempt++) {
          order = shuffle(question.answers, random).map((a) => a.answerId);
        }
        displayOrders[question.questionId] = order;
        return question;
      }
      return shuffleAnswers && type === QuestionType.Choice
        ? { ...question, answers: shuffle(question.answers, random) }
        : question;
    }),
  }));
  return { rounds: prepared, displayOrders };
}
