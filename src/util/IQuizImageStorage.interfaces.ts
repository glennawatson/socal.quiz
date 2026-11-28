import { ImageType } from "./IQuestionStorage.interfaces.ts";

/**
 * Interface for managing quiz images in a storage system. Pictures are kept per guild.
 */
export interface IQuizImageStorage {
  /**
   * Retrieves a presigned URL for accessing a question image.
   *
   * @param guildId - The guild the question belongs to.
   * @param questionId - The ID of the question.
   * @returns A promise that resolves to the presigned URL as a string.
   */
  getQuestionImagePresignedUrl(guildId: string, questionId: string): Promise<string>;

  /**
   * Retrieves a presigned URL for accessing an explanation image.
   *
   * @param guildId - The guild the question belongs to.
   * @param questionId - The ID of the question.
   * @returns A promise that resolves to the presigned URL as a string.
   */
  getExplanationImagePresignedUrl(guildId: string, questionId: string): Promise<string>;

  /**
   * Retrieves a presigned URL for accessing a file in a specified container.
   *
   * @param containerName - The name of the container.
   * @param partitionKey - The partition key of the file.
   * @returns A promise that resolves to the presigned URL as a string.
   */
  getPresignedUrl(containerName: string, partitionKey: string): Promise<string>;

  /**
   * Downloads and validates an image for use in Discord, and stores it under its guild.
   *
   * @param imageUrl - The image's data URL or Discord attachment link.
   * @param guildId - The guild the question belongs to.
   * @param questionId - The question id for the question.
   * @param imageType  - the type of image (explanation/question).
   * @returns A promise that resolves to the key of the stored image.
   */
  downloadAndValidateImageForDiscord(imageUrl: string, guildId: string, questionId: string, imageType: ImageType): Promise<string>;

  /**
   * Retrieves a presigned URL for accessing an answer image.
   *
   * @param guildId - The guild the question belongs to.
   * @param questionId - The ID of the question the answer belongs to.
   * @param answerId - The ID of the answer whose image to retrieve.
   * @returns A promise that resolves to the presigned URL as a string.
   */
  getAnswerImagePresignedUrl(guildId: string, questionId: string, answerId: string): Promise<string>;

  /**
   * Downloads and validates an image for use as an answer image, and stores it under its guild.
   *
   * @param imageUrl - The image's data URL or Discord attachment link.
   * @param guildId - The guild the question belongs to.
   * @param questionId - The ID of the question the answer belongs to.
   * @param answerId - The ID of the answer to associate the image with.
   * @returns A promise that resolves to the storage key of the stored image.
   */
  downloadAndValidateAnswerImage(imageUrl: string, guildId: string, questionId: string, answerId: string): Promise<string>;
}
