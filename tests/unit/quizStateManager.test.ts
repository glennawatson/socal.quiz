import { describe, it, expect, vi, beforeEach } from "vitest";
import { REST } from "@discordjs/rest";
import { Routes } from "discord-api-types/v10";
import { type QuizState } from "../../src/handlers/quizState.interfaces.ts";
import { type Question } from "../../src/question.interfaces.ts";
import {
  closeQuestion,
  postInterQuestionMessage,
  postQuestion,
  postRoundStart,
  postTieBreak,
  revealToPlayers,
  sendQuestionSummary,
  showFinalResults,
  showRoundResults,
  updateQuestionStatus,
} from "../../src/handlers/quizStateManager.ts";
import {
  buildFinalResultsMessage,
  buildQuestionMessage,
  buildRoundResultsMessage,
  buildRoundStartMessage,
  buildSummaryMessage,
  buildTieBreakMessage,
} from "../../src/handlers/quizMessages.ts";
import { QuizImageStorage } from "../../src/util/quizImageStorage.ts";
import { makeQuizState } from "../helpers/quizStateFactory.ts";

vi.mock("../../src/util/quizImageStorage.ts", async (importOriginal) => {
  // Only the storage class is replaced; the blob naming stays real.
  const actual = await importOriginal<typeof import("../../src/util/quizImageStorage.ts")>();
  return { ...actual, QuizImageStorage: vi.fn() };
});
vi.mock("../../src/util/answerImageComposer.ts", () => ({
  composeAnswerGrid: vi.fn(),
}));

describe("quizStateManager", () => {
  let rest: REST;
  let imageStorage: QuizImageStorage;
  let quiz: QuizState;
  let question: Question;

  beforeEach(() => {
    vi.clearAllMocks();
    rest = new REST();
    rest.post = vi.fn().mockResolvedValue({ id: "message-1" });
    rest.patch = vi.fn().mockResolvedValue({});
    imageStorage = new QuizImageStorage();
    imageStorage.getExplanationImagePresignedUrl = vi.fn().mockResolvedValue("https://example.com/explain");
    imageStorage.getQuestionImagePresignedUrl = vi.fn().mockResolvedValue("https://example.com/question");

    question = {
      questionShowTimeMs: 10,
      questionId: "questionId",
      question: "What is the capital of France?",
      answers: [
        { answerId: "1", answer: "Paris" },
        { answerId: "2", answer: "London" },
        { answerId: "3", answer: "Berlin" },
      ],
      correctAnswerId: "1",
      explanation: "Paris is the capital of France.",
      explanationImagePartitionKey: "explanationImage",
      imagePartitionKey: "questionImage",
    };
    quiz = makeQuizState({
      channelId: "channel-id",
      rounds: [{ name: "Geography", questions: [question] }],
      currentQuestionId: "questionId",
      correctUsersForQuestion: ["user1", "user2"],
      roundScores: { user1: 2, user2: 1 },
      totalScores: { user1: 10, user2: 8, user3: 5 },
      questionEndsAt: 1_700_000_000_000,
    });
  });

  it("posts the question with its picture and returns the message ID", async () => {
    const posted = await postQuestion(rest, imageStorage, quiz, question, 1);

    expect(posted).toEqual({ messageId: "message-1", imageUrl: "https://example.com/question" });
    expect(rest.post).toHaveBeenCalledWith(Routes.channelMessages("channel-id"), {
      body: buildQuestionMessage(quiz, question, 1, "open", "https://example.com/question"),
    });
  });

  it("posts a question without a picture when it has none", async () => {
    const plain = { ...question, imagePartitionKey: undefined };
    const posted = await postQuestion(rest, imageStorage, quiz, plain, 1);
    expect(posted.imageUrl).toBeUndefined();
    expect(imageStorage.getQuestionImagePresignedUrl).not.toHaveBeenCalled();
  });

  it("refreshes, pauses and closes the posted question, keeping its picture", async () => {
    quiz.questionMessageId = "message-1";
    quiz.questionImageUrl = "https://example.com/question";
    const route = Routes.channelMessage("channel-id", "message-1");

    await updateQuestionStatus(rest, quiz, question, 1);
    quiz.paused = true;
    await updateQuestionStatus(rest, quiz, question, 1);
    await closeQuestion(rest, quiz, question, 1);

    expect(vi.mocked(rest.patch).mock.calls).toEqual([
      [route, { body: buildQuestionMessage({ ...quiz, paused: false }, question, 1, "open", "https://example.com/question") }],
      [route, { body: buildQuestionMessage(quiz, question, 1, "paused", "https://example.com/question") }],
      [route, { body: buildQuestionMessage(quiz, question, 1, "closed", "https://example.com/question") }],
    ]);
  });

  it("does not edit when the question was never posted", async () => {
    await closeQuestion(rest, quiz, question, 1);
    expect(rest.patch).not.toHaveBeenCalled();
  });

  it("sends the reveal with the explanation picture", async () => {
    await sendQuestionSummary(rest, imageStorage, question, quiz, 1);

    expect(rest.post).toHaveBeenCalledWith(Routes.channelMessages("channel-id"), {
      body: buildSummaryMessage(quiz, question, 1, "https://example.com/explain"),
    });
  });

  it("sends the reveal without a picture when there is none", async () => {
    await sendQuestionSummary(rest, imageStorage, { ...question, explanationImagePartitionKey: undefined }, quiz, 1);
    expect(imageStorage.getExplanationImagePresignedUrl).not.toHaveBeenCalled();
  });

  it("edits each player's own answer confirmation without the bot token", async () => {
    quiz.answers = [
      { userId: "user1", answerId: "1", elapsedMs: 100, token: "tok1", applicationId: "app" },
      { userId: "user9", answerId: "2", elapsedMs: 100 },
    ];
    quiz.correctUsersForQuestion = ["user1"];
    quiz.lastPoints = { user1: 100 };

    await revealToPlayers(rest, quiz, question);

    expect(rest.patch).toHaveBeenCalledTimes(1);
    expect(rest.patch).toHaveBeenCalledWith(Routes.webhookMessage("app", "tok1", "@original"), {
      body: { content: "✅ You answered A · Paris — right! +100 points", allowed_mentions: { parse: [] } },
      auth: false,
    });
  });

  it("keeps going when a player's confirmation can no longer be edited", async () => {
    quiz.answers = [
      { userId: "user1", answerId: "1", elapsedMs: 1, token: "old", applicationId: "app" },
      { userId: "user2", answerId: "1", elapsedMs: 1, token: "new", applicationId: "app" },
    ];
    rest.patch = vi.fn().mockRejectedValueOnce(new Error("Unknown Webhook")).mockResolvedValue({});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await revealToPlayers(rest, quiz, question);

    expect(rest.patch).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("user1"));
  });

  it("should post the final results with the top three", async () => {
    await showFinalResults(rest, quiz);
    expect(rest.post).toHaveBeenCalledWith(Routes.channelMessages("channel-id"), { body: buildFinalResultsMessage(quiz) });
  });

  it("should post the round results with the round scores and game totals", async () => {
    await showRoundResults(rest, quiz);
    expect(rest.post).toHaveBeenCalledWith(Routes.channelMessages("channel-id"), { body: buildRoundResultsMessage(quiz) });
  });

  it("should not post round results when the round does not exist", async () => {
    quiz.rounds = [];
    await showRoundResults(rest, quiz);
    expect(rest.post).not.toHaveBeenCalled();
  });

  it("announces a tie-breaker", async () => {
    quiz.onlyUserIds = ["user1", "user2"];
    await postTieBreak(rest, quiz);
    expect(rest.post).toHaveBeenCalledWith(Routes.channelMessages("channel-id"), { body: buildTieBreakMessage(quiz) });
  });

  it("should announce the round using the first question's time when the round has none", async () => {
    quiz.rounds = [
      { name: "Warm up", questions: [question] },
      { name: "Finals", questions: [question] },
    ];
    quiz.roundIndex = 1;

    await postRoundStart(rest, quiz);

    expect(rest.post).toHaveBeenCalledWith(Routes.channelMessages("channel-id"), {
      body: buildRoundStartMessage("en", quiz.rounds[1]!, 2, 2, question.questionShowTimeMs),
    });
  });

  it("should not announce a round with no questions", async () => {
    quiz.rounds = [{ name: "Empty", questions: [] }];
    await postRoundStart(rest, quiz);
    expect(rest.post).not.toHaveBeenCalled();
  });

  describe("questions with answer pictures", () => {
    const withAnswerImages: Question = {
      questionShowTimeMs: 10,
      questionId: "questionId",
      question: "Which image is correct?",
      answers: [
        { answerId: "1", answer: "Option A", imagePartitionKey: "img1" },
        { answerId: "2", answer: "Option B", imagePartitionKey: "img2" },
      ],
      correctAnswerId: "1",
    };

    it("composes the answer pictures into one grid", async () => {
      const { composeAnswerGrid } = await import("../../src/util/answerImageComposer.ts");
      const gridBuffer = Buffer.from("grid-image-data");
      vi.mocked(composeAnswerGrid).mockResolvedValue(gridBuffer);
      imageStorage.uploadImageBuffer = vi.fn().mockResolvedValue(undefined);
      imageStorage.getPresignedUrl = vi.fn().mockResolvedValue("https://example.com/grid.jpg");

      const posted = await postQuestion(rest, imageStorage, quiz, withAnswerImages, 1);

      expect(composeAnswerGrid).toHaveBeenCalledWith(withAnswerImages.answers, "guild123", "questionId", imageStorage);
      // The grid is stored under the guild too, so another guild's game cannot overwrite it.
      expect(imageStorage.uploadImageBuffer).toHaveBeenCalledWith(gridBuffer, "AnswerImage", "guild123/questionId-answer-grid.jpg");
      expect(imageStorage.getPresignedUrl).toHaveBeenCalledWith("AnswerImage", "guild123/questionId-answer-grid");
      expect(posted.imageUrl).toBe("https://example.com/grid.jpg");
    });

    it("still posts the question when the grid fails", async () => {
      const { composeAnswerGrid } = await import("../../src/util/answerImageComposer.ts");
      vi.mocked(composeAnswerGrid).mockRejectedValue(new Error("Grid composition failed"));
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      const posted = await postQuestion(rest, imageStorage, quiz, withAnswerImages, 1);

      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining("Failed to compose answer grid"));
      expect(posted.imageUrl).toBeUndefined();
      expect(rest.post).toHaveBeenCalled();
    });
  });

  describe("postInterQuestionMessage", () => {
    it("should post a message with text content", async () => {
      await postInterQuestionMessage(rest, "channel-id", { messageId: "m1", content: "Fun fact: The sky is blue!" });

      expect(rest.post).toHaveBeenCalledWith(Routes.channelMessages("channel-id"), {
        body: { embeds: [{ title: "Did you know?", description: "Fun fact: The sky is blue!" }] },
      });
    });

    it("should post a message with image", async () => {
      await postInterQuestionMessage(rest, "channel-id", {
        messageId: "m2",
        content: "Check this out!",
        imageUrl: "https://example.com/image.png",
      });

      expect(rest.post).toHaveBeenCalledWith(Routes.channelMessages("channel-id"), {
        body: {
          embeds: [{ title: "Did you know?", description: "Check this out!", image: { url: "https://example.com/image.png" } }],
        },
      });
    });
  });
});
