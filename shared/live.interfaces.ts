import type { QuizAdvanceMode, QuizFormat } from "./quizConfig.interfaces.ts";

/** A control the web panel can send to a running quiz. */
export type LiveControlAction = "next" | "skipRound" | "extend" | "pause" | "resume" | "stop";

/** Body of a live control request. */
export interface LiveControlRequest {
  channelId: string;
  action: LiveControlAction;
  /** Seconds to add, for "extend". */
  seconds?: number | undefined;
}

/** Body of a request to start a quiz from the web. */
export interface StartQuizRequest {
  channelId: string;
  bankName: string;
  advanceMode?: QuizAdvanceMode | undefined;
  /** How this game is played; unset uses the saved setting. */
  format?: QuizFormat | undefined;
  /** Question numbers and ranges, such as "1,3,5-7". */
  questions?: string | undefined;
  round?: number | undefined;
  count?: number | undefined;
  tag?: string | undefined;
  shuffle?: boolean | undefined;
}

/** A text channel a quiz can run in. */
export interface ChannelView {
  id: string;
  name: string;
  position: number;
  /** A voice or stage channel; the quiz is played in its text chat. */
  voice: boolean;
}

/** A snapshot of a running quiz. */
export interface LiveQuizView {
  phase: "question" | "paused" | "between" | "finished";
  bankName: string;
  channelId: string;
  roundIndex: number;
  roundCount: number;
  roundName: string;
  questionNumber: number;
  questionCount: number;
  questionId?: string | undefined;
  question?: string | undefined;
  type?: string | undefined;
  answers?: { answerId: string; letter: string; text: string }[] | undefined;
  endsAt?: number | undefined;
  answered: number;
  players: number;
  stillIn: number;
  leaders: { userId: string; score: number }[];
  /** User ID to display name for the leaders; added by the web API. */
  names?: Record<string, string> | undefined;
}
