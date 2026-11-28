import { describe, it, expect, vi, beforeEach } from "vitest";
import { HttpRequest, InvocationContext } from "@azure/functions";
import { RestError } from "@azure/data-tables";
import { Config } from "../../src/util/config.ts";
import { QuestionStorage } from "../../src/util/questionStorage.ts";
import { QuizImageStorage } from "../../src/util/quizImageStorage.ts";
import {
  deleteQuestionBankHandler,
  getQuestionBankHandler,
  upsertQuestionBankHandler,
  getQuestionBankNamesHandler,
  getGuildsHandler,
} from "../../src/functions/questionBankHttpTriggers.ts";
import {
  validateAuthAndQuizMasterAccess,
  validateAuth,
  isErrorResponse,
  isValidationSuccess,
  signedInUser,
} from "../../src/util/authHelper.ts";

vi.mock("../../src/util/authHelper.ts", () => ({
  validateAuthAndQuizMasterAccess: vi.fn(),
  validateAuth: vi.fn(),
  isErrorResponse: vi.fn(),
  isValidationSuccess: vi.fn(),
  signedInUser: vi.fn(),
}));

vi.mock("../../src/util/config.ts");

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

const setupMocks = () => {
  const mockQuestionStorage = {
    getQuestionBank: vi.fn(),
    deleteQuestionBank: vi.fn(),
    getQuestionBankNames: vi.fn(),
    generateQuestion: vi.fn(),
    generateAnswer: vi.fn(),
    upsertQuestionBank: vi.fn(),
  } as any as QuestionStorage;

  const mockImageStorage = {
    downloadAndValidateImageForDiscord: vi.fn(),
    downloadAndValidateAnswerImage: vi.fn(),
  } as any as QuizImageStorage;

  const mockRest = {
    get: vi.fn(),
  };

  Config.initialize = vi.fn().mockResolvedValue(undefined);
  Config.questionStorage = mockQuestionStorage;
  Config.imageStorage = mockImageStorage;
  (Config as any).rest = mockRest;

  return { mockQuestionStorage, mockImageStorage, mockRest };
};

const createMockHttpRequest = (
  queryParams: Record<string, string>,
  body?: any,
  headers: Record<string, string> = {},
): HttpRequest =>
  ({
    query: new Map(Object.entries(queryParams)),
    text: vi.fn().mockResolvedValue(JSON.stringify(body)),
    headers: new Map(Object.entries(headers)),
  }) as any as HttpRequest;

const createMockInvocationContext = (): InvocationContext =>
  ({
    log: vi.fn(),
    error: vi.fn(),
  }) as any as InvocationContext;

describe("Question Handlers", () => {
  let mockQuestionStorage: QuestionStorage;
  let mockImageStorage: QuizImageStorage;
  let mockRest: any;
  let mockHttpRequest: HttpRequest;
  let mockInvocationContext: InvocationContext;

  beforeEach(() => {
    const mocks = setupMocks();
    mockQuestionStorage = mocks.mockQuestionStorage;
    mockImageStorage = mocks.mockImageStorage;
    mockRest = mocks.mockRest;
    mockInvocationContext = createMockInvocationContext();
    vi.mocked(validateAuthAndQuizMasterAccess).mockResolvedValue({
      guildId: "testGuildId",
      userId: "abc",
      canManageGuild: false,
    });
    vi.mocked(isErrorResponse).mockReturnValue(false);
    mockFetch.mockReset();
  });

  describe("deleteQuestionBankHandler", () => {
    beforeEach(() => {
      mockHttpRequest = createMockHttpRequest({
        bankname: "testBank",
      });
    });

    it("should return auth error when validateAuthAndQuizMasterAccess fails", async () => {
      const authError = {
        status: 401,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("Unauthorized"),
      };
      vi.mocked(validateAuthAndQuizMasterAccess).mockResolvedValue(authError);
      vi.mocked(isErrorResponse).mockReturnValue(true);

      const response = await deleteQuestionBankHandler(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(response.status).toBe(401);
    });

    it("should return 400 if bankName is missing", async () => {
      mockHttpRequest.query.delete("bankname");

      const response = await deleteQuestionBankHandler(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(response.status).toBe(400);
      expect(response.body).toBe(
        JSON.stringify("Required fields: bankName, questionId"),
      );
    });

    it("should return 200 if question bank is deleted successfully", async () => {
      (mockQuestionStorage.deleteQuestionBank as any).mockResolvedValue(undefined);

      const response = await deleteQuestionBankHandler(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(response.status).toBe(200);
      expect(response.body).toBe(
        JSON.stringify("Question deleted successfully"),
      );
    });

    it("should return 500 if an error occurs", async () => {
      (mockQuestionStorage.deleteQuestionBank as any).mockRejectedValue(
        new Error("Deletion error"),
      );

      const response = await deleteQuestionBankHandler(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(response.status).toBe(500);
      expect(response.body).toBe(JSON.stringify("Error deleting question"));
    });
  });

  describe("getQuestionBankHandler", () => {
    beforeEach(() => {
      mockHttpRequest = createMockHttpRequest({
        bankname: "testBank",
        questionId: "testQuestionId",
      });
    });

    it("should return auth error when validateAuthAndQuizMasterAccess fails", async () => {
      const authError = {
        status: 401,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("Unauthorized"),
      };
      vi.mocked(validateAuthAndQuizMasterAccess).mockResolvedValue(authError);
      vi.mocked(isErrorResponse).mockReturnValue(true);

      const response = await getQuestionBankHandler(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(response.status).toBe(401);
    });

    it("should return 400 if bankName is missing", async () => {
      mockHttpRequest.query.delete("bankname");

      const response = await getQuestionBankHandler(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(response.status).toBe(400);
      expect(response.body).toBe(JSON.stringify("Required field: bankname"));
    });

    it("should not need a question id", async () => {
      mockHttpRequest.query.delete("questionId");
      (mockQuestionStorage.getQuestionBank as any).mockResolvedValue({ name: "b", guildId: "g", questions: [] });

      const response = await getQuestionBankHandler(mockHttpRequest, mockInvocationContext);

      expect(response.status).toBe(200);
    });

    it("should return 404 for a bank that does not exist", async () => {
      (mockQuestionStorage.getQuestionBank as any).mockRejectedValue(new RestError("Not Found", { statusCode: 404 }));

      const response = await getQuestionBankHandler(mockHttpRequest, mockInvocationContext);

      expect(response.status).toBe(404);
    });

    it("should add signed preview links for stored images and skip ones that cannot be signed", async () => {
      (mockQuestionStorage.getQuestionBank as any).mockResolvedValue({
        name: "b",
        guildId: "g",
        questions: [
          {
            questionId: "q1",
            question: "?",
            correctAnswerId: "a1",
            questionShowTimeMs: 1000,
            imagePartitionKey: "q1-question",
            explanationImagePartitionKey: "q1-explanation",
            answers: [
              { answerId: "a1", answer: "A", imagePartitionKey: "a1-img" },
              { answerId: "a2", answer: "B" },
            ],
          },
        ],
      });
      mockImageStorage.getQuestionImagePresignedUrl = vi.fn().mockResolvedValue("https://q");
      mockImageStorage.getExplanationImagePresignedUrl = vi.fn().mockRejectedValue(new Error("no blob"));
      mockImageStorage.getAnswerImagePresignedUrl = vi.fn().mockResolvedValue("https://a1");
      (Config as any).imageStorage = mockImageStorage;

      const response = await getQuestionBankHandler(mockHttpRequest, mockInvocationContext);
      const question = JSON.parse(response.body as string).questions[0];

      expect(question.imagePreviewUrl).toBe("https://q");
      expect(question.explanationImagePreviewUrl).toBeUndefined();
      expect(question.answers.map((a: any) => a.imagePreviewUrl)).toEqual(["https://a1", undefined]);
    });

    it("should return 200 if question bank is retrieved successfully", async () => {
      const mockQuestionBank = {
        name: "testBank",
        guildId: "testGuildId",
        questions: [{ questionId: "testQuestionId", question: "testQuestion", answers: [] }],
      };
      (mockQuestionStorage.getQuestionBank as any).mockResolvedValue(mockQuestionBank);

      const response = await getQuestionBankHandler(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(response.status).toBe(200);
      expect(response.body).toBe(JSON.stringify(mockQuestionBank));
    });

    it("should return 500 if an error occurs", async () => {
      (mockQuestionStorage.getQuestionBank as any).mockRejectedValue(
        new Error("Fetch error"),
      );

      const response = await getQuestionBankHandler(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(response.status).toBe(500);
      expect(response.body).toBe(JSON.stringify("Error fetching question"));
    });
  });

  describe("upsertQuestionBankHandler", () => {
    beforeEach(() => {
      mockHttpRequest = createMockHttpRequest(
        {},
        {
          name: "testBank",
          guildId: "testGuildId",
          questions: [
            {
              questionId: "testQuestionId",
              question: "updated question",
              answers: [
                { answerId: "a1", answer: "answer1" },
                { answerId: "a2", answer: "answer2" },
              ],
              correctAnswerId: "a2",
              questionShowTimeMs: 30000,
            },
          ],
        },
      );
    });

    it("should return 500 if requestBody is missing", async () => {
      mockHttpRequest = createMockHttpRequest({}, null);
      (mockHttpRequest.text as any).mockResolvedValue(undefined);

      const response = await upsertQuestionBankHandler(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(response.status).toBe(500);
      expect(response.body).toBe(JSON.stringify("Invalid JSON body"));
    });

    it("should return 200 if question bank is upserted successfully", async () => {
      const response = await upsertQuestionBankHandler(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(response.status).toBe(200);
      expect(response.body).toBe(
        JSON.stringify("Question updated successfully"),
      );
    });

    it("saves with the version the editor loaded", async () => {
      mockHttpRequest = createMockHttpRequest({}, { name: "testBank", guildId: "testGuildId", questions: [], etag: 'W/"3"' });
      await upsertQuestionBankHandler(mockHttpRequest, mockInvocationContext);
      expect(mockQuestionStorage.upsertQuestionBank).toHaveBeenCalledWith(expect.objectContaining({ etag: 'W/"3"' }));
    });

    it("refuses a bank name that cannot be stored", async () => {
      mockHttpRequest = createMockHttpRequest({}, { name: "Film / TV", guildId: "testGuildId", questions: [] });
      const response = await upsertQuestionBankHandler(mockHttpRequest, mockInvocationContext);
      expect(response.status).toBe(400);
      expect(String(response.body)).toContain("cannot contain");
      expect(mockQuestionStorage.upsertQuestionBank).not.toHaveBeenCalled();
    });

    it("says to reload when the bank was changed elsewhere since it was loaded", async () => {
      (mockQuestionStorage.upsertQuestionBank as any).mockRejectedValue(new RestError("changed", { statusCode: 412 }));
      const response = await upsertQuestionBankHandler(mockHttpRequest, mockInvocationContext);
      expect(response.status).toBe(409);
      expect(String(response.body)).toContain("Reload it");
    });

    it("should return 500 if an error occurs", async () => {
      (mockQuestionStorage.upsertQuestionBank as any).mockRejectedValue(
        new RestError("busy", { statusCode: 503 }),
      );
      expect((await upsertQuestionBankHandler(mockHttpRequest, mockInvocationContext)).status).toBe(500);

      (mockQuestionStorage.upsertQuestionBank as any).mockRejectedValue(
        new Error("Update error"),
      );

      const response = await upsertQuestionBankHandler(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(response.status).toBe(500);
      expect(response.body).toBe(JSON.stringify("Error updating question"));
    });

    it("should return 400 if guildId does not match request body guildId", async () => {
      mockHttpRequest = createMockHttpRequest(
        {},
        {
          name: "testBank",
          guildId: "differentGuildId",
          questions: [],
        },
      );

      const response = await upsertQuestionBankHandler(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(response.status).toBe(400);
      expect(JSON.parse(response.body as string)).toEqual({
        error: "Guild ID's do not match with logged in guild id",
      });
    });

    it("should return auth error when validateAuthAndQuizMasterAccess fails", async () => {
      const authError = {
        status: 401,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("Unauthorized"),
      };
      vi.mocked(validateAuthAndQuizMasterAccess).mockResolvedValue(authError);
      vi.mocked(isErrorResponse).mockReturnValue(true);

      const response = await upsertQuestionBankHandler(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(response.status).toBe(401);
    });

    it("should process question images and explanation images", async () => {
      (mockImageStorage.downloadAndValidateImageForDiscord as any).mockResolvedValue("image-key");

      mockHttpRequest = createMockHttpRequest(
        {},
        {
          name: "testBank",
          guildId: "testGuildId",
          questions: [
            {
              questionId: "q1",
              question: "question with images",
              answers: [
                { answerId: "a1", answer: "answer1" },
              ],
              correctAnswerId: "a1",
              questionShowTimeMs: 30000,
              imageUrl: "https://example.com/image.jpg",
              explanationImageUrl: "https://example.com/explanation.jpg",
            },
          ],
        },
      );

      const response = await upsertQuestionBankHandler(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(response.status).toBe(200);
      expect(mockImageStorage.downloadAndValidateImageForDiscord).toHaveBeenCalledTimes(2);
    });

    it("should return 400 if question image download fails", async () => {
      (mockImageStorage.downloadAndValidateImageForDiscord as any).mockRejectedValue(
        new Error("download failed"),
      );

      mockHttpRequest = createMockHttpRequest(
        {},
        {
          name: "testBank",
          guildId: "testGuildId",
          questions: [
            {
              questionId: "q1",
              question: "question with bad image",
              answers: [],
              questionShowTimeMs: 30000,
              imageUrl: "https://example.com/bad-image.jpg",
            },
          ],
        },
      );

      const response = await upsertQuestionBankHandler(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(response.status).toBe(400);
    });

    it("should return 400 if explanation image download fails", async () => {
      (mockImageStorage.downloadAndValidateImageForDiscord as any)
        .mockResolvedValueOnce("image-key")
        .mockRejectedValueOnce(new Error("explanation download failed"));

      mockHttpRequest = createMockHttpRequest(
        {},
        {
          name: "testBank",
          guildId: "testGuildId",
          questions: [
            {
              questionId: "q1",
              question: "question with bad explanation image",
              answers: [],
              questionShowTimeMs: 30000,
              imageUrl: "https://example.com/image.jpg",
              explanationImageUrl: "https://example.com/bad-explanation.jpg",
            },
          ],
        },
      );

      const response = await upsertQuestionBankHandler(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(response.status).toBe(400);
    });

    it("should return 400 if question has no questionId", async () => {
      mockHttpRequest = createMockHttpRequest(
        {},
        {
          name: "testBank",
          guildId: "testGuildId",
          questions: [
            {
              questionId: "",
              question: "question without id",
              answers: [],
              questionShowTimeMs: 30000,
            },
          ],
        },
      );

      const response = await upsertQuestionBankHandler(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(response.status).toBe(400);
    });

    it("should return 400 if question has answers but no correctAnswerId", async () => {
      mockHttpRequest = createMockHttpRequest(
        {},
        {
          name: "testBank",
          guildId: "testGuildId",
          questions: [
            {
              questionId: "q1",
              question: "question without correct answer",
              answers: [
                { answerId: "a1", answer: "answer1" },
              ],
              correctAnswerId: "",
              questionShowTimeMs: 30000,
            },
          ],
        },
      );

      const response = await upsertQuestionBankHandler(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(response.status).toBe(400);
    });

    it("should process answer images successfully", async () => {
      (mockImageStorage.downloadAndValidateAnswerImage as any).mockResolvedValue("answer-image-key");

      mockHttpRequest = createMockHttpRequest(
        {},
        {
          name: "testBank",
          guildId: "testGuildId",
          questions: [
            {
              questionId: "q1",
              question: "question with answer images",
              answers: [
                { answerId: "a1", answer: "answer1", imageUrl: "https://example.com/answer-image.jpg" },
              ],
              correctAnswerId: "a1",
              questionShowTimeMs: 30000,
            },
          ],
        },
      );

      const response = await upsertQuestionBankHandler(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(response.status).toBe(200);
      expect(mockImageStorage.downloadAndValidateAnswerImage).toHaveBeenCalledWith(
        "https://example.com/answer-image.jpg",
        "testGuildId",
        "q1",
        "a1",
      );
    });

    it("should return 400 if answer image download fails", async () => {
      (mockImageStorage.downloadAndValidateAnswerImage as any).mockRejectedValue(
        new Error("answer image download failed"),
      );

      mockHttpRequest = createMockHttpRequest(
        {},
        {
          name: "testBank",
          guildId: "testGuildId",
          questions: [
            {
              questionId: "q1",
              question: "question with bad answer image",
              answers: [
                { answerId: "a1", answer: "answer1", imageUrl: "https://example.com/bad-answer.jpg" },
              ],
              correctAnswerId: "a1",
              questionShowTimeMs: 30000,
            },
          ],
        },
      );

      const response = await upsertQuestionBankHandler(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(response.status).toBe(400);
    });

    it("should store uploaded images and drop the upload and preview fields", async () => {
      (mockImageStorage.downloadAndValidateImageForDiscord as any).mockResolvedValue("q1-QuestionImage");
      (mockImageStorage.downloadAndValidateAnswerImage as any).mockResolvedValue("q1-a1");
      (mockQuestionStorage.upsertQuestionBank as any).mockResolvedValue(undefined);
      mockHttpRequest = createMockHttpRequest({}, {
        guildId: "testGuildId",
        name: "bank",
        questions: [
          {
            questionId: "q1",
            question: "?",
            imageUrl: "data:image/png;base64,AAAA",
            imagePreviewUrl: "https://old-preview",
            answers: [{ answerId: "a1", answer: "A", imageUrl: "data:image/png;base64,BBBB", imagePreviewUrl: "https://x" }],
            correctAnswerId: "a1",
            questionShowTimeMs: 20000,
          },
        ],
      });

      const response = await upsertQuestionBankHandler(mockHttpRequest, mockInvocationContext);

      expect(response.status).toBe(200);
      expect(mockQuestionStorage.upsertQuestionBank).toHaveBeenCalledWith({
        guildId: "testGuildId",
        name: "bank",
        questions: [
          {
            questionId: "q1",
            question: "?",
            imagePartitionKey: "q1-QuestionImage",
            answers: [{ answerId: "a1", answer: "A", imagePartitionKey: "q1-a1" }],
            correctAnswerId: "a1",
            questionShowTimeMs: 20000,
          },
        ],
      });
      const stored = JSON.stringify((mockQuestionStorage.upsertQuestionBank as any).mock.calls.at(-1)[0]);
      expect(stored).not.toContain("data:");
      expect(stored).not.toContain("Preview");
    });
  });

  describe("getQuestionBankNamesHandler", () => {
    beforeEach(() => {
      mockHttpRequest = createMockHttpRequest({});
    });

    it("should return 200 if question bank names are retrieved successfully", async () => {
      const mockBankNames = ["testBank1", "testBank2"];
      (mockQuestionStorage.getQuestionBankNames as any).mockResolvedValue(
        mockBankNames,
      );

      const response = await getQuestionBankNamesHandler(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(response.status).toBe(200);
      expect(response.body).toBe(JSON.stringify(mockBankNames));
    });

    it("should return 500 if an error occurs", async () => {
      (mockQuestionStorage.getQuestionBankNames as any).mockRejectedValue(
        new Error("Fetch error"),
      );

      const response = await getQuestionBankNamesHandler(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(response.status).toBe(500);
      expect(response.body).toBe(
        JSON.stringify("Error retrieving question bank names"),
      );
    });

    it("should return auth error when validateAuthAndQuizMasterAccess fails", async () => {
      const authError = {
        status: 401,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("Unauthorized"),
      };
      vi.mocked(validateAuthAndQuizMasterAccess).mockResolvedValue(authError);
      vi.mocked(isErrorResponse).mockReturnValue(true);

      const response = await getQuestionBankNamesHandler(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(response.status).toBe(401);
    });
  });

  describe("getGuildsHandler", () => {
    beforeEach(() => {
      mockHttpRequest = createMockHttpRequest(
        {},
        undefined,
        { Authorization: "Bearer test-token" },
      );
    });

    it("should return auth error when validateAuth fails", async () => {
      const authError = {
        status: 401,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("Unauthorized"),
      };
      vi.mocked(validateAuth).mockResolvedValue(authError);
      vi.mocked(isValidationSuccess).mockReturnValue(false);

      const response = await getGuildsHandler(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(response.status).toBe(401);
    });

    it("should return 200 with accessible guilds on success", async () => {
      vi.mocked(validateAuth).mockResolvedValue({ token: "test-token" });
      vi.mocked(isValidationSuccess).mockReturnValue(true);
      vi.mocked(signedInUser).mockResolvedValue({
        user: { id: "u" } as never,
        guilds: [
          { id: "guild1", name: "Guild 1" },
          { id: "guild2", name: "Guild 2" },
          { id: "guild3", name: "Guild 3" },
        ] as never,
      });
      mockRest.get.mockResolvedValueOnce([
        { id: "guild1", name: "Guild 1" },
        { id: "guild3", name: "Guild 3" },
      ]);

      const response = await getGuildsHandler(mockHttpRequest, mockInvocationContext);

      expect(response.status).toBe(200);
      const body = JSON.parse(response.body as string);
      expect(body.map((g: { id: string }) => g.id)).toEqual(["guild1", "guild3"]);
      expect(signedInUser).toHaveBeenCalledWith("test-token");
    });

    it("reads every page of the bot's guilds", async () => {
      vi.mocked(validateAuth).mockResolvedValue({ token: "test-token" });
      vi.mocked(isValidationSuccess).mockReturnValue(true);
      vi.mocked(signedInUser).mockResolvedValue({ user: { id: "u" } as never, guilds: [{ id: "late" }] as never });
      const firstPage = Array.from({ length: 200 }, (_, i) => ({ id: `b${String(i).padStart(3, "0")}` }));
      mockRest.get.mockResolvedValueOnce(firstPage).mockResolvedValueOnce([{ id: "late" }]);

      const response = await getGuildsHandler(mockHttpRequest, mockInvocationContext);

      expect(JSON.parse(response.body as string)).toEqual([{ id: "late" }]);
      const query = (call: number) => String((mockRest.get.mock.calls[call]![1] as { query: URLSearchParams }).query);
      expect(query(0)).toBe("limit=200&after=0");
      expect(query(1)).toBe("limit=200&after=b199");
    });

    it("should return 500 if user guilds fetch fails", async () => {
      vi.mocked(validateAuth).mockResolvedValue({ token: "test-token" });
      vi.mocked(isValidationSuccess).mockReturnValue(true);
      vi.mocked(signedInUser).mockResolvedValue("Could not get the user guilds");

      const response = await getGuildsHandler(mockHttpRequest, mockInvocationContext);

      expect(response.status).toBe(500);
      expect(response.body).toBe(JSON.stringify("Error retrieving user guilds"));
    });

    it("should return 500 if bot guilds fetch fails", async () => {
      vi.mocked(validateAuth).mockResolvedValue({ token: "test-token" });
      vi.mocked(isValidationSuccess).mockReturnValue(true);
      vi.mocked(signedInUser).mockResolvedValue({ user: { id: "u" } as never, guilds: [{ id: "guild1" }] as never });
      mockRest.get.mockRejectedValueOnce(new Error("Bot API error"));

      const response = await getGuildsHandler(mockHttpRequest, mockInvocationContext);

      expect(response.status).toBe(500);
      expect(response.body).toBe(JSON.stringify("Error retrieving guilds"));
    });
  });
});