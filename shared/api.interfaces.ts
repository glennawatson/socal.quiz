import type { Answer } from "./answer.interfaces.js";
import type { Question } from "./question.interfaces.js";
import type { QuestionBank } from "./questionBank.interfaces.js";

/**
 * Request body for creating or updating an answer via the API.
 * Extends {@link Answer} with an optional image URL for upload.
 */
export interface AnswerRequestBody extends Answer {
  /** Optional URL of a new image to store for this answer; a `data:` URL holds an uploaded file. */
  imageUrl?: string | undefined;
}

/**
 * Request body for creating or updating a question via the API.
 * Extends {@link Question} (excluding `answers`) with optional image URLs
 * and uses {@link AnswerRequestBody} for its answers.
 */
export interface QuestionRequestBody extends Omit<Question, "answers"> {
  /** Optional URL of a new question image; a `data:` URL holds an uploaded file. */
  imageUrl?: string | undefined;
  /** Optional URL of a new explanation image; a `data:` URL holds an uploaded file. */
  explanationImageUrl?: string | undefined;
  /** The list of answers for this question, each potentially including an image URL. */
  answers: AnswerRequestBody[];
}

/**
 * Request body for creating or updating an entire question bank via the API.
 * Extends {@link QuestionBank} with {@link QuestionRequestBody} entries.
 */
export interface QuestionBankRequestBody extends QuestionBank {
  /** The list of questions in this bank, using the API request body format. */
  questions: QuestionRequestBody[];
}

/** An answer as the web editor loads it, with a viewable link to its stored image. */
export interface AnswerView extends Answer {
  /** A short-lived signed URL for the stored image, if the answer has one. */
  imagePreviewUrl?: string | undefined;
}

/** A question as the web editor loads it, with viewable links to its stored images. */
export interface QuestionView extends Omit<Question, "answers"> {
  /** A short-lived signed URL for the stored question image, if any. */
  imagePreviewUrl?: string | undefined;
  /** A short-lived signed URL for the stored explanation image, if any. */
  explanationImagePreviewUrl?: string | undefined;
  /** The answers, with their image links. */
  answers: AnswerView[];
}

/** A question bank as the web editor loads it. */
export interface QuestionBankView extends Omit<QuestionBank, "questions"> {
  /** The questions, with their image links. */
  questions: QuestionView[];
}

/** A Discord role the quizmaster role can be chosen from. */
export interface GuildRoleSummary {
  /** The Discord role ID. */
  id: string;
  /** The role name. */
  name: string;
  /** The role colour as an RGB integer; 0 means no colour. */
  color: number;
}

/** The guild's roles and whether the caller may change the quizmaster role. */
export interface GuildRolesResponse {
  /** Whether the caller owns the guild or has Manage Server. */
  canManageGuild: boolean;
  /** The roles, highest first. */
  roles: GuildRoleSummary[];
}

/**
 * Result of upserting a single question, indicating success or failure.
 */
export interface UpsertResult {
  /** The ID of the question that was upserted. */
  questionId: string;
  /** Whether the upsert succeeded. */
  success: boolean;
  /** Error message if the upsert failed. */
  errorMessage?: string;
}
