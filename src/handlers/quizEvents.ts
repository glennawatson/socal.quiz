/** The external events a running quiz orchestration listens for. */
export const QuizEvent = {
  /** A user answered the current question. */
  Answer: "answerQuestion",
  /** The quizmaster skipped the current question, or moved on from a pause. */
  NextQuestion: "nextQuestion",
  /** The quizmaster skipped the rest of the current round. */
  SkipRound: "skipRound",
  /** The quizmaster stopped the quiz. */
  Cancel: "cancelQuiz",
} as const;

/** Union of the quiz's external event names. */
export type QuizEvent = (typeof QuizEvent)[keyof typeof QuizEvent];
