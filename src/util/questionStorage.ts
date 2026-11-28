import { odata, RestError, TableClient, type TableEntity, type TableEntityResult } from "@azure/data-tables";
import { randomUUID } from "node:crypto";
import type { Question } from "../question.interfaces.ts";
import type { Answer } from "../answer.interfaces.ts";
import { ImageType, type IQuestionStorage } from "./IQuestionStorage.interfaces.ts";
import { QuizImageStorage } from "./quizImageStorage.ts";
import type { QuestionBank } from "../questionBank.interfaces.ts";
import { fromJsonProperties, toJsonProperties } from "./tableJson.ts";

/**
 * Manages question bank persistence in Azure Table Storage.
 */
export class QuestionStorage implements IQuestionStorage {
  private quizQuestionsClient: TableClient;

  private readonly quizImageClient: QuizImageStorage;

  /**
   * Creates a new QuestionStorage instance, connecting to Azure Table Storage for question bank persistence.
   *
   * @param quizImageClient - The image storage client for handling question images.
   * @param connectionString - The Azure Storage connection string.
   * @param tableClient - An optional pre-constructed TableClient instance.
   */
  constructor(
    quizImageClient: QuizImageStorage,
    connectionString?: string  ,
    tableClient?: TableClient,
  ) {
    this.quizImageClient = quizImageClient;
    if (!tableClient) {
      connectionString ??= process.env.AZURE_STORAGE_CONNECTION_STRING;

      if (!connectionString) {
        throw new Error("invalid azure storage connection string");
      }

      this.quizQuestionsClient =
        TableClient.fromConnectionString(connectionString, "QuizQuestionBanks");
    } else {
      this.quizQuestionsClient = tableClient;
    }
  }

  /**
   * Initializes the backing table in Azure Table Storage, creating it if it does not already exist.
   *
   * @returns A promise that resolves when the table exists.
   */
  public initialize(): Promise<void> {
    return this.quizQuestionsClient.createTable();
  }

  /**
   * Upserts a question bank entity into Azure Table Storage using a table transaction.
   *
   * @param questionBank - The question bank to upsert.
   * @returns A promise that resolves when the upsert completes.
   */
  async upsertQuestionBank(questionBank: QuestionBank): Promise<void> {
    const problem = questionBankProblem(questionBank);
    if (problem) throw new Error(problem);

    // Replace rather than merge, so a bank that shrinks does not leave stale JSON parts behind.
    const entity = toTableEntity(questionBank);
    if (questionBank.etag === undefined) {
      await this.quizQuestionsClient.upsertEntity(entity, "Replace");
    } else {
      // Fails with 412 if someone saved the bank since this copy was read.
      await this.quizQuestionsClient.updateEntity(entity, "Replace", { etag: questionBank.etag });
    }
  }

  /**
   * Downloads, validates and stores an image for a question.
   *
   * @param imageUrl - Where to download the image from.
   * @param guildId - The guild the question belongs to.
   * @param questionId - The question the image belongs to.
   * @param imageType - Whether the image goes with the question or its explanation.
   * @returns A promise that resolves when the image is stored.
   */
  async storeQuestionImage(imageUrl: string, guildId: string, questionId: string, imageType: ImageType): Promise<void> {
    await this.quizImageClient.downloadAndValidateImageForDiscord(imageUrl, guildId, questionId, imageType);
  }

  /**
   * Generates a new answer object with a random UUID identifier.
   *
   * @param answerText - The text of the answer.
   * @returns The newly created answer object.
   */
  generateAnswer(answerText: string): Promise<Answer> {
    return Promise.resolve({ answer: answerText, answerId: randomUUID() });
  }

  /**
   * Retrieves a question bank from Azure Table Storage by guild ID and bank name.
   *
   * @param guildId - The guild identifier.
   * @param bankName - The name of the question bank.
   * @returns The question bank entity.
   */
  async getQuestionBank(guildId: string, bankName: string): Promise<QuestionBank> {
    const entity = await this.quizQuestionsClient.getEntity<TableEntity<QuestionBankColumns>>(guildId, bankName);
    return fromTableEntity(entity);
  }

  /**
   * Retrieves all unique question bank names for a given guild from Azure Table Storage.
   *
   * @param guildId - The guild identifier.
   * @returns An array of question bank names.
   */
  async getQuestionBankNames(guildId: string): Promise<string[]> {
    // The odata tag quotes and escapes the value itself.
    const entities = await Array.fromAsync(
      this.quizQuestionsClient.listEntities<TableEntity<QuestionBankColumns>>({
        queryOptions: { filter: odata`PartitionKey eq ${guildId}`, select: ["RowKey"] },
      }),
    );
    // A selected-column query can return rows without a key at runtime, whatever the SDK's types say.
    return [...new Set(entities.flatMap((entity) => (entity.rowKey ? [entity.rowKey] : [])))];
  }

  /**
   * Deletes a question bank entity from Azure Table Storage by guild ID and bank name.
   *
   * @param guildId - The guild identifier.
   * @param bankName - The name of the question bank to delete.
   * @returns A promise that resolves when the deletion completes.
   */
  async deleteQuestionBank(guildId: string, bankName: string): Promise<void> {
    await this.quizQuestionsClient.deleteEntity(guildId, bankName);
  }

  /**
   * Generates a new question object, downloading and validating any associated images for Discord.
   *
   * @param guildId - The guild the question belongs to, which its pictures are stored under.
   * @param questionText - The text of the question.
   * @param answers - The list of answers for the question.
   * @param correctAnswerId - The ID of the correct answer.
   * @param questionShowTimeMs - How long the question is shown, in milliseconds.
   * @param imageUrl - An optional URL for the question image.
   * @param explanation - An optional explanation for the correct answer.
   * @param explanationImageUrl - An optional URL for the explanation image.
   * @returns The newly created question object.
   */
  async generateQuestion(
    guildId: string,
    questionText: string,
    answers: Answer[],
    correctAnswerId: string,
    questionShowTimeMs = 20000,
    imageUrl?: string,
    explanation?: string,
    explanationImageUrl?: string,
  ): Promise<Question> {
    const questionId = randomUUID();

    let imagePartitionKey: string | undefined;
    let explanationImagePartitionKey: string | undefined;

    if (imageUrl) {
      imagePartitionKey = `${questionId}-question`;
      await this.quizImageClient.downloadAndValidateImageForDiscord(imageUrl, guildId, questionId, ImageType.Question);
    }

    if (explanationImageUrl) {
      explanationImagePartitionKey = `${questionId}-explanation`;
      await this.quizImageClient.downloadAndValidateImageForDiscord(
        explanationImageUrl,
        guildId,
        questionId,
        ImageType.Explanation,
      );
    }

    return {
      questionId,
      question: questionText,
      answers,
      correctAnswerId,
      questionShowTimeMs,
      imagePartitionKey,
      explanation,
      explanationImagePartitionKey,
    };
  }
}

/** The primitive columns of a question bank row; the questions are stored with {@link toJsonProperties}. */
interface QuestionBankColumns {
  guildId: string;
  name: string;
  [jsonColumn: string]: unknown;
}

/**
 * Converts a QuestionBank domain object into an Azure Table Storage entity with partition and row keys.
 *
 * @param questionBank - The question bank to convert.
 * @returns The Azure Table entity representation.
 */
function toTableEntity(questionBank: QuestionBank): TableEntity<QuestionBankColumns> {
  return {
    partitionKey: questionBank.guildId,
    rowKey: questionBank.name,
    guildId: questionBank.guildId,
    name: questionBank.name,
    ...toJsonProperties("questions", questionBank.questions),
  };
}

/**
 * Converts a stored row back into a QuestionBank.
 *
 * @param entity - The Azure Table entity.
 * @returns The question bank.
 */
function fromTableEntity(entity: TableEntityResult<QuestionBankColumns>): QuestionBank {
  return {
    guildId: entity.guildId,
    name: entity.name,
    questions: fromJsonProperties<Question[]>(entity, "questions") ?? [],
    etag: entity.etag,
  };
}

/** Discord limits an autocomplete choice, which bank names are offered as, to 100 characters. */
export const MaxBankNameLength = 100;

/**
 * Table Storage keeps an entity under 1 MiB, counting text as two bytes a character. A bank's questions are one
 * entity, so a bank this big is refused before Table Storage fails on it.
 */
const MaxBankCharacters = 480_000;

/**
 * Says why a bank cannot be saved: a name Table Storage forbids as a row key or Discord cannot offer, or too many
 * questions for one stored row.
 *
 * @param bank - The bank to check.
 * @returns The problem, or undefined if the bank can be saved.
 */
export function questionBankProblem(bank: Pick<QuestionBank, "name" | "questions">): string | undefined {
  const name = bank.name;
  if (name.trim() === "") return "A question bank needs a name.";
  if (name.length > MaxBankNameLength) return `A question bank's name can be at most ${MaxBankNameLength} characters.`;
  // Row keys cannot hold these characters or control characters.
  if (/[/\\#?\p{Cc}]/u.test(name)) return "A question bank's name cannot contain / \\ # or ?.";
  if (JSON.stringify(bank.questions).length > MaxBankCharacters) {
    return "This bank is too big to store in one piece. Split its questions into two banks.";
  }
  return undefined;
}

/** How many times a change to a bank is retried when someone else saved it first. */
const BankUpdateAttempts = 5;

/**
 * Reads, changes and saves a bank, starting again from a fresh read if someone else saved it in between, so an
 * edit from Discord never overwrites one made on the website at the same moment.
 *
 * @param work - Reads the bank, changes it and saves it with the ETag it was read with.
 * @returns What the work returned.
 */
export async function withBankRetry<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      // 412: changed since it was read. 409: created since it was found missing.
      const conflict = error instanceof RestError && (error.statusCode === 412 || error.statusCode === 409);
      if (!conflict || attempt >= BankUpdateAttempts) throw error;
    }
  }
}
