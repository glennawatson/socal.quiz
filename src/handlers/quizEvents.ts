/** The external events a running quiz orchestration listens for. */
export const QuizEvent = {
  /** A user answered the current question, or asked for its hint. */
  Answer: "answerQuestion",
  /** The quizmaster skipped the current question, or moved on from a pause. */
  NextQuestion: "nextQuestion",
  /** The quizmaster skipped the rest of the current round. */
  SkipRound: "skipRound",
  /** The quizmaster stopped the quiz. */
  Cancel: "cancelQuiz",
  /** The quizmaster gave the current question more time; the payload is `{ seconds }`. */
  Extend: "extendTime",
  /** The quizmaster paused the current question. */
  Pause: "pauseQuiz",
  /** The quizmaster resumed a paused question. */
  Resume: "resumeQuiz",
  /** The quizmaster fixed a player's score or place in the game; the payload is a `PlayerCorrection`. */
  Correct: "correctPlayer",
} as const;

/** Union of the quiz's external event names. */
export type QuizEvent = (typeof QuizEvent)[keyof typeof QuizEvent];
