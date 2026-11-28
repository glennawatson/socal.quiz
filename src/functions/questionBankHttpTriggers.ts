import {
  app,
  HttpRequest,
  type HttpResponseInit,
  InvocationContext,
} from "@azure/functions";
import { Config } from "../util/config.ts";
import {ImageType} from "../util/IQuestionStorage.interfaces.ts";
import {
  isErrorResponse, isValidationSuccess, signedInUser, validateAuth,
  validateAuthAndQuizMasterAccess,
} from "../util/authHelper.ts";
import { type RESTAPIPartialCurrentUserGuild, Routes } from "discord-api-types/v10";
import type { REST } from "@discordjs/rest";
import type { Question } from "../question.interfaces.ts";
import type { IQuizImageStorage } from "../util/IQuizImageStorage.interfaces.ts";
import type { QuestionBank } from "../questionBank.interfaces.ts";
import { questionBankProblem } from "../util/questionStorage.ts";

import type { AnswerRequestBody, QuestionBankView, QuestionView } from "../../shared/api.interfaces.ts";
import { RestError } from "@azure/data-tables";

/** Extends Question with optional image URLs and answer bodies for the HTTP request payload. */
interface QuestionRequestBody extends Question {
  imageUrl?: string;
  explanationImageUrl?: string;
  answers: AnswerRequestBody[];
}

/** Request body for upserting a question bank, including all its questions. */
interface QuestionBankRequestBody extends QuestionBank {
  questions: QuestionRequestBody[];
}

/** Result of processing a single question during upsert — tracks success or failure per question. */
interface UpsertResult {
  questionId: string;
  success: boolean;
  errorMessage?: string;
}

/**
 * Processes a single question's images (question image, explanation image, and answer images)
 * by downloading and validating them for Discord embedding.
 * Returns a result indicating success or the first image processing failure encountered.
 *
 * @param requestBody - The question request body containing image URLs to process.
 * @param imageStorage - The image storage service for downloading and validating images.
 * @param guildId - The guild the question belongs to, which its pictures are stored under.
 * @returns A promise that resolves to the upsert result indicating success or failure.
 */
async function processQuestion(
  requestBody: QuestionRequestBody,
  imageStorage: IQuizImageStorage,
  guildId: string,
): Promise<UpsertResult> {
  if (!requestBody.questionId) {
    return {
      questionId: requestBody.questionId,
      success: false,
      errorMessage: "Required fields: questionId",
    };
  }

  if (requestBody.answers.length > 0 && !requestBody.correctAnswerId) {
    return {
      questionId: requestBody.questionId,
      success: false,
      errorMessage: `Must have correct answer ID with answers for question with id ${requestBody.questionId} and question text ${requestBody.question}`,
    };
  }

  const { imageUrl, explanationImageUrl, questionId } = requestBody;
  if (imageUrl) {
    try {
      requestBody.imagePartitionKey = await imageStorage.downloadAndValidateImageForDiscord(
        imageUrl,
        guildId,
        questionId,
        ImageType.Question,
      );
    } catch {
      return { questionId, success: false, errorMessage: `failed to download question image ${imageUrl}` };
    }
  }

  if (explanationImageUrl) {
    try {
      requestBody.explanationImagePartitionKey = await imageStorage.downloadAndValidateImageForDiscord(
        explanationImageUrl,
        guildId,
        questionId,
        ImageType.Explanation,
      );
    } catch {
      return { questionId, success: false, errorMessage: `failed to download explanation image ${explanationImageUrl}` };
    }
  }

  // Process answer images
  for (const answer of requestBody.answers) {
    if (answer.imageUrl) {
      try {
        answer.imagePartitionKey = await imageStorage.downloadAndValidateAnswerImage(
          answer.imageUrl,
          guildId,
          questionId,
          answer.answerId,
        );
      } catch {
        return { questionId: requestBody.questionId, success: false, errorMessage: `failed to download answer image for answer ${answer.answerId}: ${answer.imageUrl}` };
      }
    }
  }

  return { questionId: requestBody.questionId, success: true };
}

/** Result of validating the request's auth and required query parameters. */
interface ValidationResult {
  guildId: string;
  bankName: string;
}

/**
 * Type guard that determines whether a validation result is an HTTP error response
 * rather than a successful ValidationResult.
 *
 * @param validationResult - The result to check.
 * @returns True if the result is an HTTP error response.
 */
function isErrorValidationResult(validationResult: ValidationResult | HttpResponseInit): validationResult is HttpResponseInit {
  return "status" in validationResult;
}

/**
 * Validates the request by checking guild ownership auth and extracting the
 * required "bankname" query parameter. Returns either a ValidationResult on
 * success or an HttpResponseInit error response.
 *
 * @param req - The incoming HTTP request.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves to either a ValidationResult or an HTTP error response.
 */
async function validate(req: HttpRequest,
                  context: InvocationContext) : Promise<ValidationResult | HttpResponseInit>
{
  const authResult = await validateAuthAndQuizMasterAccess(req, context);
  if (isErrorResponse(authResult)) return authResult;
  const { guildId } = authResult;

  const bankName: string | null = req.query.get("bankname");

  if (!bankName) {
    return {
      status: 400,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify("Required fields: bankName, questionId"),
    };
  }

  return { guildId, bankName };
}

/**
 * Deletes an entire question bank for the authenticated guild by bank name.
 *
 * @param req - The incoming HTTP request.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves to the HTTP response indicating success or failure.
 */
export async function deleteQuestionBankHandler(
  req: HttpRequest,
  context: InvocationContext,
): Promise<HttpResponseInit> {

  await Config.initialize();
  const questionStorage = Config.questionStorage;

  const validationResult: ValidationResult | HttpResponseInit = await validate(req, context);
  if (isErrorValidationResult(validationResult)) return validationResult;

  try {
    await questionStorage.deleteQuestionBank(validationResult.guildId, validationResult.bankName);

    return {
      status: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify("Question deleted successfully"),
    };
  } catch (error) {
    context.error(`Could not delete the question ${String(error)}`);
    return {
      status: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(`Error deleting question`),
    };
  }
}

/**
 * Signs a stored image's URL so the web editor can show it, or gives up quietly if it cannot.
 *
 * @param hasImage - Whether the item has a stored image.
 * @param sign - Creates the signed URL.
 * @returns The signed URL, or undefined.
 */
async function previewUrl(hasImage: unknown, sign: () => Promise<string>): Promise<string | undefined> {
  if (!hasImage) {
    return undefined;
  }

  try {
    return await sign();
  } catch {
    return undefined;
  }
}

/**
 * Adds signed preview URLs for a bank's stored images, so the web editor can show them.
 *
 * @param bank - The stored bank.
 * @param imageStorage - Where the images are stored.
 * @returns The bank with preview URLs.
 */
export async function toQuestionBankView(bank: QuestionBank, imageStorage: IQuizImageStorage): Promise<QuestionBankView> {
  const questions: QuestionView[] = await Promise.all(
    bank.questions.map(async (question) => ({
      ...question,
      imagePreviewUrl: await previewUrl(question.imagePartitionKey, () =>
        imageStorage.getQuestionImagePresignedUrl(bank.guildId, question.questionId),
      ),
      explanationImagePreviewUrl: await previewUrl(question.explanationImagePartitionKey, () =>
        imageStorage.getExplanationImagePresignedUrl(bank.guildId, question.questionId),
      ),
      answers: await Promise.all(
        question.answers.map(async (answer) => ({
          ...answer,
          imagePreviewUrl: await previewUrl(answer.imagePartitionKey, () =>
            imageStorage.getAnswerImagePresignedUrl(bank.guildId, question.questionId, answer.answerId),
          ),
        })),
      ),
    })),
  );

  return { ...bank, questions };
}

/**
 * Drops the upload and preview fields from a question before it is stored: uploads are already in blob
 * storage by then, a `data:` URL can be megabytes, and preview links expire.
 *
 * @param question - The question from the request.
 * @returns The question to store.
 */
export function toStoredQuestion(question: QuestionRequestBody): Question {
  return {
    questionId: question.questionId,
    question: question.question,
    answers: question.answers.map((answer) => ({
      answerId: answer.answerId,
      answer: answer.answer,
      imagePartitionKey: answer.imagePartitionKey,
    })),
    correctAnswerId: question.correctAnswerId,
    questionShowTimeMs: question.questionShowTimeMs,
    imagePartitionKey: question.imagePartitionKey,
    explanation: question.explanation,
    explanationImagePartitionKey: question.explanationImagePartitionKey,
    type: question.type,
    acceptedAnswers: question.acceptedAnswers,
    numericAnswer: question.numericAnswer,
    tolerance: question.tolerance,
    hint: question.hint,
    tags: question.tags,
    points: question.points,
  };
}

/**
 * Retrieves a question bank for the authenticated guild, with preview links for its images.
 * Requires the "bankname" query parameter.
 *
 * @param req - The incoming HTTP request.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves to the HTTP response containing the question bank or an error.
 */
export async function getQuestionBankHandler(
  req: HttpRequest,
  context: InvocationContext,
): Promise<HttpResponseInit> {
  const authResult = await validateAuthAndQuizMasterAccess(req, context);
  if (isErrorResponse(authResult)) return authResult;
  const { guildId } = authResult;

  await Config.initialize();
  const questionStorage = Config.questionStorage;

  const bankName: string | null = req.query.get("bankname");

  if (!bankName) {
    return {
      status: 400,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify("Required field: bankname"),
    };
  }

  try {
    const bank = await questionStorage.getQuestionBank(guildId, bankName);

    return {
      status: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(await toQuestionBankView(bank, Config.imageStorage)),
    };
  } catch (error) {
    if (error instanceof RestError && error.statusCode === 404) {
      return {
        status: 404,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(`There is no question bank called ${bankName}`),
      };
    }

    context.error(`Could not get the question ${String(error)}`);
    return {
      status: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(`Error fetching question`),
    };
  }
}

/**
 * Creates or updates a question bank for the authenticated guild.
 * Parses the JSON body, validates guild ownership, processes all question and answer
 * images, and persists the question bank to storage.
 *
 * @param req - The incoming HTTP request containing the question bank JSON body.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves to the HTTP response indicating success or failure.
 */
export async function upsertQuestionBankHandler(
    req: HttpRequest,
    context: InvocationContext,
): Promise<HttpResponseInit> {
  const authResult = await validateAuthAndQuizMasterAccess(req, context);
  if (isErrorResponse(authResult)) return authResult;

  const guildId: string = authResult.guildId;

  try {
    await Config.initialize();
    const questionStorage = Config.questionStorage;
    const imageStorage = Config.imageStorage;
    let requestBody: QuestionBankRequestBody;

    try {
      requestBody = JSON.parse(await req.text()) as QuestionBankRequestBody;
    } catch (error) {
      context.error(`Could not upsert the question bank, since we are unable to read the request body ${String(error)}`);
      return {
        status: 500,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("Invalid JSON body"),
      };
    }

    if (guildId !== requestBody.guildId) {
      console.error(`Guild mismatch ${guildId} ${requestBody.guildId}`);
      return {
        status: 400,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({error: "Guild ID's do not match with logged in guild id"}),
      };
    }

    const problem = questionBankProblem(requestBody);
    if (problem) {
      return { status: 400, headers: { "Content-Type": "application/json" }, body: JSON.stringify(problem) };
    }

    const processedQuestions: UpsertResult[] = await Promise.all(
      requestBody.questions.map((question) => processQuestion(question, imageStorage, guildId)),
    );

    if (processedQuestions.some(x => !x.success)) {
      console.error("Could not process the questions.");
      return {
        status: 400,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(processedQuestions),
      };
    }

    await questionStorage.upsertQuestionBank({
      guildId: requestBody.guildId,
      name: requestBody.name,
      questions: requestBody.questions.map(toStoredQuestion),
      // The version the editor loaded, so a change made in Discord since then is not overwritten.
      etag: requestBody.etag,
    });

    return {
      status: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify("Question updated successfully"),
    };
  } catch (error) {
    if (error instanceof RestError && error.statusCode === 412) {
      return {
        status: 409,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("This bank was changed somewhere else, such as in Discord. Reload it to see the changes, then save again."),
      };
    }
    context.error(`Could not update the question ${String(error)}`);
    return {
      status: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(`Error updating question`),
    };
  }
}

/**
 * Returns the list of question bank names for the authenticated guild.
 *
 * @param req - The incoming HTTP request.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves to the HTTP response containing the bank names or an error.
 */
export async function getQuestionBankNamesHandler(
  req: HttpRequest,
  context: InvocationContext,
): Promise<HttpResponseInit> {
  const authResult = await validateAuthAndQuizMasterAccess(req, context);
  if (isErrorResponse(authResult)) return authResult;
  const { guildId } = authResult;

  await Config.initialize();
  const questionStorage = Config.questionStorage;

  try {
    const bankNames = await questionStorage.getQuestionBankNames(guildId);

    return {
      status: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(bankNames),
    };
  } catch (error) {
    context.error(`Could not retrieve question bank names: ${String(error)}`);
    return {
      status: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify("Error retrieving question bank names"),
    };
  }
}

/** Discord returns at most this many guilds per page of `/users/@me/guilds`. */
const GuildsPerPage = 200;

/**
 * Lists every guild the bot is in, reading all pages.
 *
 * @param rest - The bot's Discord REST client.
 * @returns The guild IDs.
 */
async function allBotGuildIds(rest: REST): Promise<Set<string>> {
  const ids = new Set<string>();
  let after = "0";
  for (;;) {
    const page = (await rest.get(Routes.userGuilds(), {
      query: new URLSearchParams({ limit: String(GuildsPerPage), after }),
    })) as RESTAPIPartialCurrentUserGuild[];
    for (const guild of page) ids.add(guild.id);
    if (page.length < GuildsPerPage) return ids;
    // Guilds come in ID order, so the next page starts after the last one here.
    after = page.reduce((_last, guild) => guild.id, after);
  }
}

/**
 * Returns the list of Discord guilds accessible to the authenticated user
 * that the bot is also a member of. Cross-references the user's guilds
 * (from Discord API) with the bot's guilds.
 *
 * @param req - The incoming HTTP request.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves to the HTTP response containing the accessible guilds or an error.
 */
export async function getGuildsHandler(
  req: HttpRequest,
  context: InvocationContext
): Promise<HttpResponseInit> {
  await Config.initialize(); // Ensure configuration is loaded

  const botRest = Config.rest;

  const authResult = await validateAuth(req, context);
  if (!isValidationSuccess(authResult)) return authResult;

  try {
    const signedIn = await signedInUser(authResult.token);
    if (typeof signedIn === "string") {
      context.error(`Could not retrieve user guilds: ${signedIn}`);
      return {
        status: 500,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("Error retrieving user guilds"),
      };
    }

    const botGuilds = await allBotGuildIds(botRest);
    // Only the guilds the bot is also in can be managed.
    const accessibleGuilds = signedIn.guilds.filter((userGuild) => botGuilds.has(userGuild.id));

    return {
      status: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(accessibleGuilds),
    };
  } catch (error) {
    context.error(`Could not retrieve bot guilds: ${String(error)}`);
    return {
      status: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify("Error retrieving guilds"),
    };
  }
}

app.http("getGuilds", {
  methods: ["GET"],
  authLevel: "anonymous",
  handler: getGuildsHandler,
});

app.http("getQuestionBankNames", {
  methods: ["GET"],
  authLevel: "anonymous",
  handler: getQuestionBankNamesHandler,
});

app.http("getQuestionBank", {
  methods: ["GET"],
  authLevel: "anonymous",
  handler: getQuestionBankHandler,
});

app.http("deleteQuestionBank", {
  methods: ["DELETE"],
  authLevel: "anonymous",
  handler: deleteQuestionBankHandler,
});

app.http("upsertQuestionBank", {
  methods: ["PUT"],
  authLevel: "anonymous",
  handler: upsertQuestionBankHandler,
});
