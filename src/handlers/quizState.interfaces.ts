import type { Question } from "../question.interfaces.js";
import type { InterQuestionMessage, QuizAdvanceMode } from "../quizConfig.interfaces.js";

/** User ID to points. A plain object so the state survives the JSON round trip Durable Functions makes. */
export type Scoreboard = Record<string, number>;

/** One round of a running quiz. */
export interface QuizRound {
  /** The round name shown when the round starts and in its results. */
  name: string;
  /** The questions in this round, in play order. */
  questions: Question[];
  /** How long each question stays open, in milliseconds. Unset uses each question's own time. */
  questionTimeMs?: number | undefined;
}

/**
 * The runtime state of a quiz session in a guild channel.
 *
 * Durable Functions passes this between the orchestrator and its activities as JSON,
 * so it only holds plain objects and arrays.
 */
export interface QuizState {
  /** The Discord guild (server) ID where the quiz is running. */
  guildId: string;
  /** The Discord channel ID where the quiz is running. */
  channelId: string;
  /** The rounds to play, in order. */
  rounds: QuizRound[];
  /** The index into {@link rounds} of the round being played. */
  roundIndex: number;
  /** The ID of the question being shown, or `undefined` between questions. */
  currentQuestionId: string | undefined;
  /** Points scored in the current round. */
  roundScores: Scoreboard;
  /** Points scored across every finished round. */
  totalScores: Scoreboard;
  /** Users who have answered the current question. */
  answeredUsersForQuestion: string[];
  /** Users who answered the current question correctly. */
  correctUsersForQuestion: string[];
  /** Whether the quiz moves on by itself or waits for the quizmaster. */
  advanceMode: QuizAdvanceMode;
  /** Milliseconds to show each answer summary before moving on in auto mode. */
  summaryDurationMs: number;
  /** Messages posted between questions (e.g. trivia facts). */
  interQuestionMessages: InterQuestionMessage[];
}

/**
 * Finds the question being shown and its 1-based number within the current round.
 *
 * @param quiz - The quiz state.
 * @returns The current question and its number, or `undefined` when no question is being shown.
 */
export function getCurrentQuestion(
  quiz: QuizState,
): { question: Question; questionNumber: number } | undefined {
  const questions = quiz.rounds[quiz.roundIndex]?.questions ?? [];
  const index = questions.findIndex((q) => q.questionId === quiz.currentQuestionId);
  const question = questions[index];
  return question ? { question, questionNumber: index + 1 } : undefined;
}
