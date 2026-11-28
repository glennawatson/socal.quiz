import type { Question } from "../question.interfaces.ts";
import type { Answer } from "../answer.interfaces.ts";
import type { QuestionBank } from "../questionBank.interfaces.ts";

/**
 * Interface for managing questions in a storage system.
 */
export interface IQuestionStorage {
  /**
   * Retrieves all questions from a specified question bank.
   *
   * @param guildId - The ID of the guild.
   * @param bankName - The name of the question bank.
   * @returns A promise that resolves to an array of Question objects.
   */
  getQuestionBank(guildId: string, bankName: string): Promise<QuestionBank>;

  /**
   * Deletes a specified question bank and all its questions.
   *
   * @param guildId - The ID of the guild.
   * @param bankName - The name of the question bank to delete.
   * @returns A promise that resolves when the question bank is deleted.
   */
  deleteQuestionBank(guildId: string, bankName: string): Promise<void>;

  /**
   * Retrieves all unique question bank names.
   *
   * @param guildId - The ID of the guild.
   * @returns A promise that resolves to an array of unique question bank names.
   */
  getQuestionBankNames(guildId: string): Promise<string[]>;

  /**
   * Generates a new question object.
   *
   * @param guildId - The guild the question belongs to, which its pictures are stored under.
   * @param questionText - The text of the question.
   * @param answers - An array of possible answers.
   * @param correctAnswerId - The ID of the correct answer.
   * @param questionShowTimeMs - The time in milliseconds for how long the question should be shown.
   * @param imageUrl - The URL of an optional image associated with the question.
   * @param explanation - An optional explanation for the question.
   * @param explanationImageUrl - The URL of an optional explanation image.
   * @returns A promise that resolves to the generated Question object.
   */
  generateQuestion(
    guildId: string,
    questionText: string,
    answers: Answer[],
    correctAnswerId: string,
    questionShowTimeMs: number,
    imageUrl?: string,
    explanation?: string,
    explanationImageUrl?: string,
  ): Promise<Question>;

  /**
   * Generates a new answer object.
   *
   * @param answerText - The text of the answer.
   * @returns A promise that resolves to the generated Answer object.
   */
  generateAnswer(answerText: string): Promise<Answer>;

  /**
   * Upserts questions into the storage.
   *
   * @param questionBank - The question bank to upsert.
   * @returns A promise that resolves when the questions are upserted.
   */
  upsertQuestionBank(questionBank: QuestionBank) : Promise<void>;

  /**
   * Downloads an image, checks it is one Discord can show, and stores it for a question.
   *
   * @param imageUrl - Where to download the image from, such as a Discord attachment URL.
   * @param guildId - The guild the question belongs to.
   * @param questionId - The question the image belongs to.
   * @param imageType - Whether the image goes with the question or its explanation.
   * @returns A promise that resolves when the image is stored.
   */
  storeQuestionImage(imageUrl: string, guildId: string, questionId: string, imageType: ImageType): Promise<void>;
}

/**
 * Discriminator for the type of image associated with a quiz question.
 * - `"QuestionImage"` -- the main question image.
 * - `"ExplanationImage"` -- the image shown with the explanation after answering.
 * - `"AnswerImage"` -- an image associated with an individual answer option.
 */
export const ImageType = {
  Question: "QuestionImage",
  Explanation: "ExplanationImage",
  Answer: "AnswerImage",
} as const;

/** Union type of allowed image type values. */
export type ImageType = (typeof ImageType)[keyof typeof ImageType];

