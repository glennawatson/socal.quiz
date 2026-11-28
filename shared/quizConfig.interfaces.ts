/**
 * A message displayed between quiz questions (e.g. trivia facts, sponsor messages).
 */
export interface InterQuestionMessage {
  /** Unique identifier for this inter-question message. */
  messageId: string;
  /** The text content of the message. */
  content: string;
  /** Optional URL to an image displayed alongside the message. */
  imageUrl?: string | undefined;
}

/**
 * Allowed values for how quiz questions advance to the next question.
 * - `"auto"` -- the quiz runs through the selected questions on its own timers.
 * - `"manual"` -- the quizmaster moves to each question and round with `/next_question`.
 */
export const QuizAdvanceMode = {
  Auto: "auto",
  Manual: "manual",
} as const;

/** Union type of allowed quiz advance mode values. */
export type QuizAdvanceMode = (typeof QuizAdvanceMode)[keyof typeof QuizAdvanceMode];

/**
 * One round of a question bank: a named group of questions that share a time limit.
 * Scores are totalled at the end of each round and again for the whole game.
 */
export interface QuizRoundConfig {
  /** The round name shown when the round starts and in its results. */
  name: string;
  /** The IDs of the bank's questions in this round, in play order. */
  questionIds: string[];
  /** How long each question in this round stays open, in milliseconds. Unset uses each question's own time. */
  questionTimeMs?: number | undefined;
}

/**
 * Per-guild (and optionally per-question-bank) quiz configuration.
 *
 * All optional fields fall back to the defaults defined in {@link defaultQuizConfig}
 * when not explicitly set.
 */
export interface GuildQuizConfig {
  /** The Discord guild (server) ID this config belongs to. */
  guildId: string;
  /** The configuration scope -- either `"default"` for guild-wide defaults or a question bank name. */
  scope: string;
  /** How long each question is displayed before auto-advancing, in milliseconds. */
  defaultQuestionShowTimeMs?: number | undefined;
  /** Controls whether questions advance automatically or require manual advancement. */
  advanceMode?: QuizAdvanceMode | undefined;
  /** Messages displayed between questions. */
  interQuestionMessages?: InterQuestionMessage[] | undefined;
  /** Milliseconds to display the answer summary before advancing. */
  summaryDurationMs?: number | undefined;
  /** The Discord role whose members can run quizzes and edit questions. Only read from the guild-wide (`"default"`) scope. */
  quizMasterRoleId?: string | undefined;
  /** The rounds a question bank is played in. Only read from a bank scope; unset plays the whole bank as one round. */
  rounds?: QuizRoundConfig[] | undefined;
}

/**
 * Fully resolved quiz configuration.
 * Produced by merging a {@link GuildQuizConfig} with {@link defaultQuizConfig}.
 */
export interface ResolvedQuizConfig {
  /** How long each question is displayed before auto-advancing, in milliseconds. */
  defaultQuestionShowTimeMs: number;
  /** Controls whether questions advance automatically or require manual advancement. */
  advanceMode: QuizAdvanceMode;
  /** Messages displayed between questions. */
  interQuestionMessages: InterQuestionMessage[];
  /** Milliseconds to display the answer summary before advancing. */
  summaryDurationMs: number;
  /** The guild's quizmaster role, if one is set. */
  quizMasterRoleId: string | undefined;
  /** The bank's rounds; empty plays the whole bank as one round. */
  rounds: QuizRoundConfig[];
}

/**
 * Default quiz configuration values used when no guild or bank-level
 * overrides are specified.
 */
export const defaultQuizConfig: ResolvedQuizConfig = {
  defaultQuestionShowTimeMs: 20000,
  advanceMode: QuizAdvanceMode.Auto,
  interQuestionMessages: [],
  summaryDurationMs: 5000,
  quizMasterRoleId: undefined,
  rounds: [],
};
