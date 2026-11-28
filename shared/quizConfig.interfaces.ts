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
  /** Multiplies every question's points in this round, such as 2 for a double-points final; unset means 1. */
  pointsMultiplier?: number | undefined;
}

/** How a game is played. */
export const QuizFormat = {
  /** Everyone plays every question and the highest score wins. */
  Classic: "classic",
  /** A wrong or missed answer knocks a player out; the last one standing wins. */
  LastStanding: "lastStanding",
  /** Like last one standing, but each wrong or missed answer costs one of three lives. */
  ThreeLives: "threeLives",
  /** Only the quickest correct answer to each question scores. */
  FastestFinger: "fastestFinger",
} as const;

/** How many lives a player starts with in each knockout format. */
export const FormatLives: Partial<Record<QuizFormat, number>> = {
  [QuizFormat.LastStanding]: 1,
  [QuizFormat.ThreeLives]: 3,
};

/** Union type of the game formats. */
export type QuizFormat = (typeof QuizFormat)[keyof typeof QuizFormat];

/** Optional scoring rules. */
export interface ScoringRules {
  /** Faster correct answers score more, from full points down to half at the buzzer. */
  speedBonus: boolean;
  /** Each answer in a row of correct answers adds a bonus, up to a cap. */
  streakBonus: boolean;
  /** Players may wager on an answer: half as many points again if right, lose half if wrong. */
  confidence: boolean;
  /** Breaks a tie for first place with a sudden-death question. */
  tieBreaker: boolean;
}

/** A quiz that starts by itself on a timetable. */
export interface QuizSchedule {
  /** Identifies the schedule. */
  scheduleId: string;
  /** The question bank to play. */
  bankName: string;
  /** The channel to play in. */
  channelId: string;
  /** Days of the week to play, 0 for Sunday to 6 for Saturday. */
  daysOfWeek: number[];
  /** The start time in UTC, as "HH:MM". */
  timeUtc: string;
  /** Play only this many random questions, such as 1 for a daily question; unset plays the bank. */
  questionCount?: number | undefined;
  /** Whether to also create a Discord Scheduled Event so members get a reminder. */
  createDiscordEvent?: boolean | undefined;
  /** When the schedule last started a quiz, as an ISO time. */
  lastRunUtc?: string | undefined;
  /** The ISO start time the Discord event was created for, so it is created once. */
  eventCreatedForUtc?: string | undefined;
  /** The Discord event created for that start, so it can be started when the quiz begins. Kept by the bot. */
  discordEventId?: string | undefined;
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
  /** Optional scoring rules. */
  scoring?: Partial<ScoringRules> | undefined;
  /** How the game is played. */
  format?: QuizFormat | undefined;
  /** Discord roles that form teams; a player's team is the first of these roles they have. */
  teamRoleIds?: string[] | undefined;
  /** A Discord role given to each game's winners and taken from the previous ones. Guild scope only. */
  winnerRoleId?: string | undefined;
  /** Who holds the winner role now, so it can be taken back after the next game. Kept by the bot. */
  lastWinnerUserIds?: string[] | undefined;
  /** Quizzes that start by themselves. Guild scope only. */
  schedules?: QuizSchedule[] | undefined;
  /** Whether to shuffle the answers of each question. */
  shuffleAnswers?: boolean | undefined;
  /** The language for the bot's messages, such as "en", "es", "fr" or "de"; unset uses the server's language. */
  locale?: string | undefined;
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
  /** The scoring rules in force. */
  scoring: ScoringRules;
  /** How the game is played. */
  format: QuizFormat;
  /** The team roles; empty means no teams. */
  teamRoleIds: string[];
  /** The winner role, if any. */
  winnerRoleId: string | undefined;
  /** Whether to shuffle answers. */
  shuffleAnswers: boolean;
  /** The language override, if any. */
  locale: string | undefined;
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
  scoring: { speedBonus: false, streakBonus: false, confidence: false, tieBreaker: false },
  format: QuizFormat.Classic,
  teamRoleIds: [],
  winnerRoleId: undefined,
  shuffleAnswers: false,
  locale: undefined,
};