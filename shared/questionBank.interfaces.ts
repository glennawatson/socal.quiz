import type { Question } from "./question.interfaces.ts";

/**
 * Represents a named collection of quiz questions belonging to a guild.
 */
export interface QuestionBank {
  /** The display name of the question bank. */
  name: string;
  /** The Discord guild (server) ID that owns this question bank. */
  guildId: string;
  /** The ordered list of questions in this bank. */
  questions: Question[];
  /**
   * The stored version this copy was read from. Saving with it fails if the bank changed in the meantime, so a save
   * from the website and an edit from Discord cannot silently overwrite each other. Unset for a new bank.
   */
  etag?: string | undefined;
}
