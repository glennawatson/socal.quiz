import type { Answer } from "./answer.interfaces.js";

/**
 * How a question is answered.
 * - `"choice"` -- pick one of the answers (the default).
 * - `"truefalse"` -- pick True or False; stored as a two-answer choice question.
 * - `"typed"` -- type the answer; close spellings of an accepted answer count.
 * - `"number"` -- type a number; answers within the tolerance count, and if nobody is that close the closest guess wins.
 * - `"order"` -- type the answers' letters in the right order; `answers` holds them in that order.
 */
export const QuestionType = {
  Choice: "choice",
  TrueFalse: "truefalse",
  Typed: "typed",
  Number: "number",
  Order: "order",
} as const;

/** Union type of the question types. */
export type QuestionType = (typeof QuestionType)[keyof typeof QuestionType];

/**
 * Represents a single quiz question with its answers and display metadata.
 */
export interface Question {
  /** Unique identifier for this question. */
  questionId: string;
  /** The question text displayed to users. May contain Discord markdown. */
  question: string;
  /** The answers to pick from; for an order question, the items in their correct order. */
  answers: Answer[];
  /** The `answerId` of the correct answer, for choice and true/false questions. */
  correctAnswerId: string;
  /** Partition key referencing the question's image in blob storage, if any. */
  imagePartitionKey?: string | undefined;
  /** Optional explanation text shown after the answer is revealed. */
  explanation?: string | undefined;
  /** Partition key referencing the explanation's image in blob storage, if any. */
  explanationImagePartitionKey?: string | undefined;
  /** How long this question is displayed before auto-advancing, in milliseconds. */
  questionShowTimeMs: number;
  /** How the question is answered; unset means a choice question. */
  type?: QuestionType | undefined;
  /** For a typed question, every spelling that counts as right. */
  acceptedAnswers?: string[] | undefined;
  /** For a number question, the right number. */
  numericAnswer?: number | undefined;
  /** For a number question, how far off a guess may be and still count. */
  tolerance?: number | undefined;
  /** A clue players can ask for, at the cost of half the points. */
  hint?: string | undefined;
  /** Labels for filtering and random picks, such as "history" or "easy". */
  tags?: string[] | undefined;
  /** A points multiplier for this question; unset means 1. */
  points?: number | undefined;
}
