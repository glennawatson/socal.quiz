import type { Question } from "../question.interfaces.ts";
import type { InterQuestionMessage, QuizAdvanceMode, QuizFormat, ScoringRules } from "../quizConfig.interfaces.ts";
import type { PlayerAnswer } from "./scoring.ts";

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
  /** Multiplies the points for every question in the round; unset means 1. */
  pointsMultiplier?: number | undefined;
}

/** An answer as the quiz records it: the scoring input, plus what is needed to tell the player how they did. */
export interface RecordedAnswer extends PlayerAnswer {
  /** The player's team role, if the game has teams. */
  teamId?: string | undefined;
  /** The answer interaction's token, used to edit the player's private confirmation at the reveal. */
  token?: string | undefined;
  /** The application the token belongs to. */
  applicationId?: string | undefined;
}

/** How one question went, kept for the game's history. */
export interface QuestionStat {
  questionId: string;
  question: string;
  roundIndex: number;
  answered: number;
  correct: number;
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
  /** The bank being played. */
  bankName: string;
  /** When the game started, as an ISO time. */
  startedAt: string;
  /** The language for the bot's messages. */
  locale: string;
  /** The rounds to play, in order. */
  rounds: QuizRound[];
  /** Questions not in any round, kept for a tie-breaker. */
  spareQuestions: Question[];
  /** For order questions, the answer IDs in the shuffled order players see. */
  displayOrders: Record<string, string[]>;
  /** The index into {@link rounds} of the round being played. */
  roundIndex: number;
  /** The ID of the question being shown, or `undefined` between questions. */
  currentQuestionId: string | undefined;
  /** The Discord message showing the current question. */
  questionMessageId?: string | undefined;
  /** The picture shown with the current question, reused when its message is edited. */
  questionImageUrl?: string | undefined;
  /** When the current question closes, in milliseconds since the epoch. */
  questionEndsAt?: number | undefined;
  /** Whether the quizmaster has paused the current question. */
  paused?: boolean | undefined;
  /** Answers to the current question, in the order they arrived. */
  answers: RecordedAnswer[];
  /** Players who asked for a hint on the current question. */
  hintsUsed: string[];
  /** Players allowed to answer the current question; unset means everyone not knocked out. Used by the tie-breaker. */
  onlyUserIds?: string[] | undefined;
  /** Points scored in the current round. */
  roundScores: Scoreboard;
  /** Points scored across every finished round. */
  totalScores: Scoreboard;
  /** Points each player earned on the last question, for their private reveal. */
  lastPoints: Scoreboard;
  /** Users who have answered the current question. */
  answeredUsersForQuestion: string[];
  /** Users who answered the current question correctly. */
  correctUsersForQuestion: string[];
  /** Each player's current run of correct answers. */
  streaks: Scoreboard;
  /** Each player's longest run of correct answers this game. */
  bestStreaks: Scoreboard;
  /** Each player's fastest correct answer, in milliseconds. */
  fastestCorrectMs: Scoreboard;
  /** Correct answers per player in the current round, for perfect rounds. */
  roundCorrect: Scoreboard;
  /** Perfect rounds per player this game. */
  perfectRounds: Scoreboard;
  /** Questions each player answered this game. */
  answeredCounts: Scoreboard;
  /** Questions each player got right this game. */
  correctCounts: Scoreboard;
  /** Each player's team role, if the game has teams. */
  teams: Record<string, string>;
  /** Players knocked out, for the knockout formats. */
  eliminated: string[];
  /** Players knocked out by the last question, for its summary. */
  lastEliminated?: string[] | undefined;
  /** Lives each player has lost, for the knockout formats. Missing from games started before lives existed. */
  livesLost?: Scoreboard | undefined;
  /** Players who lost a life on the last question but are still in, for its summary. */
  lastLostLife?: string[] | undefined;
  /** Who won the tie-breaker, if one was played. */
  tieBreakWinner?: string | undefined;
  /** Why first place stays shared: no question was left for a tie-breaker, or nobody got it right. */
  tieUnbroken?: "noQuestion" | "nobodyRight" | undefined;
  /** When the game ended, set by the orchestrator so recording it twice gives the same history entry. */
  endedAt?: string | undefined;
  /** Everyone who has answered at least once. */
  players: string[];
  /** Per-question results for the game's history. */
  questionStats: QuestionStat[];
  /** Whether the quiz moves on by itself or waits for the quizmaster. */
  advanceMode: QuizAdvanceMode;
  /** How the game is played. */
  format: QuizFormat;
  /** The scoring rules in force. */
  rules: ScoringRules;
  /** Team roles; empty means no teams. */
  teamRoleIds: string[];
  /** Milliseconds to show each answer summary before moving on in auto mode. */
  summaryDurationMs: number;
  /** Messages posted between questions (e.g. trivia facts). */
  interQuestionMessages: InterQuestionMessage[];
}

/**
 * Finds the question being shown and its 1-based number within the current round.
 * A tie-breaker question comes from {@link QuizState.spareQuestions} and is numbered 1.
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
  if (question) {
    return { question, questionNumber: index + 1 };
  }

  const spare = quiz.spareQuestions.find((q) => q.questionId === quiz.currentQuestionId);
  return spare ? { question: spare, questionNumber: 1 } : undefined;
}

/**
 * Lists a question's answers in the order players see them: shuffled for an order question, as stored otherwise.
 *
 * @param quiz - The quiz state.
 * @param question - The question.
 * @returns The answers in display order.
 */
export function displayedAnswers(quiz: QuizState, question: Question): Question["answers"] {
  const order = quiz.displayOrders[question.questionId];
  if (!order) return question.answers;
  const byId = new Map(question.answers.map((a) => [a.answerId, a]));
  return order.map((id) => byId.get(id)).filter((a) => a !== undefined);
}

/**
 * Creates a fresh quiz state, ready to start.
 *
 * @param init - The fields that differ between games.
 * @returns The quiz state.
 */
export function createQuizState(
  init: Pick<
    QuizState,
    | "guildId"
    | "channelId"
    | "bankName"
    | "startedAt"
    | "locale"
    | "rounds"
    | "spareQuestions"
    | "displayOrders"
    | "advanceMode"
    | "format"
    | "rules"
    | "teamRoleIds"
    | "summaryDurationMs"
    | "interQuestionMessages"
  >,
): QuizState {
  return {
    ...init,
    roundIndex: 0,
    currentQuestionId: undefined,
    answers: [],
    hintsUsed: [],
    roundScores: {},
    totalScores: {},
    lastPoints: {},
    answeredUsersForQuestion: [],
    correctUsersForQuestion: [],
    streaks: {},
    bestStreaks: {},
    fastestCorrectMs: {},
    roundCorrect: {},
    perfectRounds: {},
    answeredCounts: {},
    correctCounts: {},
    teams: {},
    eliminated: [],
    livesLost: {},
    players: [],
    questionStats: [],
  };
}
