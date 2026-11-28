/** How one question went in a finished game. */
export interface QuestionStatView {
  questionId: string;
  question: string;
  roundIndex: number;
  answered: number;
  correct: number;
}

/** A finished game, for the history page. */
export interface GameRecord {
  gameId: string;
  guildId: string;
  bankName: string;
  channelId: string;
  startedAt: string;
  endedAt: string;
  playerCount: number;
  /** Players who finished first. */
  winners: string[];
  /** Final points per player. */
  scores: Record<string, number>;
  questionStats: QuestionStatView[];
}

/** Recent games with the players' display names. */
export interface GameHistoryResponse {
  games: GameRecord[];
  /** User ID to display name, for players still in the server. */
  names: Record<string, string>;
}

/** A leaderboard with the players' display names. */
export interface LeaderboardResponse {
  entries: LeaderboardEntry[];
  /** User ID to display name, for players still in the server. */
  names: Record<string, string>;
}

/** One leaderboard row, for the web leaderboard. */
export interface LeaderboardEntry {
  userId: string;
  points: number;
  games: number;
  wins: number;
  correct: number;
  answered: number;
}
