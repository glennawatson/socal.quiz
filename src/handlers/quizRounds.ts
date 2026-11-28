import type { Question } from "../question.interfaces.js";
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
export function parseQuestionSelection(
  selection: string,
  questionCount: number,
): QuestionSelectionResult {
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
  /** The bank name, used to name a single round. */
  bankName: string;
}

/** The result of {@link buildRounds}. */
export type BuildRoundsResult = { ok: true; rounds: QuizRound[] } | { ok: false; error: string };

/**
 * Works out the rounds to play from the bank, its round setup and the quizmaster's choices.
 *
 * @param options - The bank questions, round setup and selection.
 * @returns The rounds to play, or why they could not be built.
 */
export function buildRounds(options: BuildRoundsOptions): BuildRoundsResult {
  const { questions, roundConfigs, selectedQuestionNumbers, onlyRound, bankName } = options;

  if (selectedQuestionNumbers) {
    const selected = selectedQuestionNumbers
      .map((n) => questions[n - 1])
      .filter((q): q is Question => q !== undefined);
    return { ok: true, rounds: [{ name: bankName, questions: selected }] };
  }

  const byId = new Map(questions.map((q) => [q.questionId, q]));
  const rounds: QuizRound[] =
    roundConfigs.length === 0
      ? [{ name: bankName, questions }]
      : roundConfigs.map((config) => ({
          name: config.name,
          questionTimeMs: config.questionTimeMs,
          questions: config.questionIds
            .map((id) => byId.get(id))
            .filter((q): q is Question => q !== undefined),
        }));

  if (onlyRound !== undefined) {
    const round = rounds[onlyRound - 1];
    if (!round) {
      return { ok: false, error: `Round ${onlyRound} does not exist; this bank has ${rounds.length}.` };
    }
    return round.questions.length === 0
      ? { ok: false, error: `Round ${onlyRound} (${round.name}) has no questions.` }
      : { ok: true, rounds: [round] };
  }

  const playable = rounds.filter((round) => round.questions.length > 0);
  return playable.length === 0
    ? { ok: false, error: "None of this bank's rounds have any questions." }
    : { ok: true, rounds: playable };
}
