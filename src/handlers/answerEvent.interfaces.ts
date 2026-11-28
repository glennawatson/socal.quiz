/** What a player did, raised on the quiz orchestration. */
export interface AnswerEvent {
  /** An answer (the default) or a request for the hint. */
  kind?: "answer" | "hint" | undefined;
  /** The player. */
  userId: string;
  /** The question the player was looking at, so a late answer is not applied to the next one. */
  questionId?: string | undefined;
  /** The answer picked, for choice and true/false questions. */
  selectedAnswerId?: string | undefined;
  /** The text typed, for typed, number and order questions. */
  text?: string | undefined;
  /** Whether the player wagered on this answer. */
  boosted?: boolean | undefined;
  /** The player's Discord roles, used to find their team. */
  roles?: string[] | undefined;
  /** The interaction token, used to edit the player's private confirmation at the reveal. */
  token?: string | undefined;
  /** The application the token belongs to. */
  applicationId?: string | undefined;
}

/**
 * Type guard that validates an unknown value is an AnswerEvent.
 *
 * @param event - The value to check.
 * @returns True if the value is an AnswerEvent with a player and either an answer or a hint request.
 */
export function isAnswerEvent(event: unknown): event is AnswerEvent {
  if (typeof event !== "object" || event === null) return false;
  const candidate = event as Partial<AnswerEvent>;
  return (
    typeof candidate.userId === "string" &&
    (candidate.kind === "hint" ||
      typeof candidate.selectedAnswerId === "string" ||
      typeof candidate.text === "string")
  );
}
