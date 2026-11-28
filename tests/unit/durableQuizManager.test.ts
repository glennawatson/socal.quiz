import { describe, it, beforeEach, expect, vi } from "vitest";
import { REST } from "@discordjs/rest";
import { DurableQuizManager } from "../../src/handlers/durableQuizManager.js";
import { IQuestionStorage } from "../../src/util/IQuestionStorage.interfaces.js";
import { DurableClient } from "durable-functions";
import { createEphemeralResponse } from "../../src/util/interactionHelpers.js";
import { QuizState } from "../../src/handlers/quizState.interfaces.js";
import { GuildQuizConfigStorage } from "../../src/util/guildQuizConfigStorage.js";

function createQuizState(guildId: string, channelId: string): QuizState {
  return {
    guildId,
    channelId,
    rounds: [],
    roundIndex: 0,
    currentQuestionId: undefined,
    roundScores: {},
    totalScores: {},
    answeredUsersForQuestion: [],
    correctUsersForQuestion: [],
    advanceMode: "auto",
    summaryDurationMs: 5000,
    interQuestionMessages: [],
  };
}

describe("DurableQuizManager", () => {
  let durableQuizManager: DurableQuizManager;
  let durableClientMock: DurableClient;

  beforeEach(() => {
    vi.restoreAllMocks();
    durableClientMock = {
      raiseEvent: vi.fn(),
      startNew: vi.fn(),
      terminate: vi.fn(),
    } as unknown as DurableClient;

    durableQuizManager = new DurableQuizManager(
      {} as REST,
      {} as IQuestionStorage,
      durableClientMock,
      {} as GuildQuizConfigStorage,
    );
  });

  describe("answerInteraction", () => {
    it("should return an ephemeral response if instanceId is missing", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const response = await durableQuizManager.answerInteraction("", "", "user123", "answer123");
      expect(response).toEqual(createEphemeralResponse("No active quiz could be found"));
    });

    it("should raise the answer event and tell only the player their answer is locked in", async () => {
      const response = await durableQuizManager.answerInteraction("guild123", "channel123", "user123", "answer123");

      expect(durableClientMock.raiseEvent).toHaveBeenCalledWith(
        "guild123-channel123",
        "answerQuestion",
        { userId: "user123", selectedAnswerId: "answer123" },
        {},
      );
      expect(response).toEqual(
        createEphemeralResponse(
          "Your answer is locked in. Your first answer to each question is the one that counts.",
        ),
      );
    });

    it("should return an ephemeral response if an error occurs", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      durableClientMock.raiseEvent = vi.fn().mockRejectedValue(new Error("Error"));
      const response = await durableQuizManager.answerInteraction("guild123", "channel123", "user123", "answer123");
      expect(response).toEqual(createEphemeralResponse("There was an error submitting your answer."));
    });
  });

  describe("stopQuiz", () => {
    it("should return if instanceId is missing", async () => {
      const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      await durableQuizManager.stopQuiz("", "");

      expect(consoleErrorSpy).toHaveBeenCalledWith("could not find a valid guild or channel id");
      expect(durableClientMock.raiseEvent).not.toHaveBeenCalled();
      expect(durableClientMock.terminate).not.toHaveBeenCalled();
    });

    it("should raise a cancelQuiz event", async () => {
      await durableQuizManager.stopQuiz("guild123", "channel123");
      expect(durableClientMock.raiseEvent).toHaveBeenCalledWith("guild123-channel123", "cancelQuiz", {});
    });

    it("should terminate the quiz if raising event fails", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      durableClientMock.raiseEvent = vi.fn().mockRejectedValue(new Error("Error"));
      await durableQuizManager.stopQuiz("guild123", "channel123");
      expect(durableClientMock.terminate).toHaveBeenCalledWith("guild123-channel123", "Quiz stopped");
    });
  });

  describe("runQuiz", () => {
    it("should return if instanceId is missing", async () => {
      const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      await durableQuizManager.runQuiz(createQuizState("", ""));

      expect(consoleErrorSpy).toHaveBeenCalledWith("could not find a valid guild or channel id");
      expect(durableClientMock.startNew).not.toHaveBeenCalled();
    });

    it("should start a new quiz instance", async () => {
      const quizState = createQuizState("guild123", "channel123");
      await durableQuizManager.runQuiz(quizState);
      expect(durableClientMock.startNew).toHaveBeenCalledWith("QuizOrchestrator", {
        input: quizState,
        instanceId: "guild123-channel123",
      });
    });
  });

  describe("nextQuizQuestion", () => {
    it("should return if instanceId is missing", async () => {
      const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      await durableQuizManager.nextQuizQuestion("", "");

      expect(consoleErrorSpy).toHaveBeenCalledWith("could not find a valid guild or channel id");
      expect(durableClientMock.raiseEvent).not.toHaveBeenCalled();
    });

    it("should raise a single nextQuestion event", async () => {
      await durableQuizManager.nextQuizQuestion("guild123", "channel123");
      expect(durableClientMock.raiseEvent).toHaveBeenCalledTimes(1);
      expect(durableClientMock.raiseEvent).toHaveBeenCalledWith("guild123-channel123", "nextQuestion", {}, {});
    });
  });

  describe("skipRound", () => {
    it("should raise a skipRound event", async () => {
      await durableQuizManager.skipRound("guild123", "channel123");
      expect(durableClientMock.raiseEvent).toHaveBeenCalledWith("guild123-channel123", "skipRound", {}, {});
    });
  });
});
