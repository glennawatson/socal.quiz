import { describe, it, beforeEach, expect, vi } from "vitest";
import { REST } from "@discordjs/rest";
import { DurableQuizManager, generateInstanceId } from "../../src/handlers/durableQuizManager.ts";
import { type IQuestionStorage } from "../../src/util/IQuestionStorage.interfaces.ts";
import { DurableClient } from "durable-functions";
import { GuildQuizConfigStorage } from "../../src/util/guildQuizConfigStorage.ts";
import { makeQuizState } from "../helpers/quizStateFactory.ts";

describe("DurableQuizManager", () => {
  let durableQuizManager: DurableQuizManager;
  let durableClientMock: DurableClient;

  beforeEach(() => {
    vi.restoreAllMocks();
    durableClientMock = {
      raiseEvent: vi.fn(),
      startNew: vi.fn(),
      terminate: vi.fn(),
      getStatus: vi.fn(),
    } as unknown as DurableClient;

    durableQuizManager = new DurableQuizManager(
      {} as REST,
      {} as IQuestionStorage,
      durableClientMock,
      {} as GuildQuizConfigStorage,
    );
  });

  it("names the instance after the guild and channel", () => {
    expect(generateInstanceId("g", "c")).toBe("g-c");
    expect(generateInstanceId("", "c")).toBeNull();
  });

  describe("raiseAnswer", () => {
    it("returns false without a guild or channel", async () => {
      expect(await durableQuizManager.raiseAnswer("", "", { userId: "u" })).toBe(false);
      expect(durableClientMock.raiseEvent).not.toHaveBeenCalled();
    });

    it("raises the answer event with everything the player sent", async () => {
      const event = { kind: "answer" as const, userId: "user123", questionId: "q1", selectedAnswerId: "a1", boosted: true };
      expect(await durableQuizManager.raiseAnswer("guild123", "channel123", event)).toBe(true);
      expect(durableClientMock.raiseEvent).toHaveBeenCalledWith("guild123-channel123", "answerQuestion", event, {});
    });

    it("returns false when no quiz is running", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      durableClientMock.raiseEvent = vi.fn().mockRejectedValue(new Error("not found"));
      expect(await durableQuizManager.raiseAnswer("guild123", "channel123", { userId: "u" })).toBe(false);
    });
  });

  describe("correctPlayer", () => {
    it("sends a fix to the running quiz", async () => {
      durableClientMock.getStatus = vi.fn().mockResolvedValue({ runtimeStatus: "Running", customStatus: { phase: "between" } });
      durableClientMock.raiseEvent = vi.fn().mockResolvedValue(undefined);
      const correction = { userId: "u", kind: "add" as const, points: 5 };

      expect(await durableQuizManager.correctPlayer("guild123", "channel123", correction)).toBe(true);
      expect(durableClientMock.raiseEvent).toHaveBeenCalledWith("guild123-channel123", "correctPlayer", correction, {});
    });

    it("says when no quiz is running to fix", async () => {
      durableClientMock.getStatus = vi.fn().mockResolvedValue({ runtimeStatus: "Completed", customStatus: {} });
      durableClientMock.raiseEvent = vi.fn();
      expect(await durableQuizManager.correctPlayer("guild123", "channel123", { userId: "u", kind: "revive", points: 0 })).toBe(false);
      expect(durableClientMock.raiseEvent).not.toHaveBeenCalled();
    });
  });

  describe("getLiveStatus", () => {
    it("returns the custom status of a running quiz", async () => {
      const live = { phase: "question", questionId: "q1" };
      durableClientMock.getStatus = vi.fn().mockResolvedValue({ runtimeStatus: "Running", customStatus: live });
      expect(await durableQuizManager.getLiveStatus("guild123", "channel123")).toEqual(live);
    });

    it("returns undefined while a running quiz has not set its status yet", async () => {
      durableClientMock.getStatus = vi.fn().mockResolvedValue({ runtimeStatus: "Running", customStatus: null });
      expect(await durableQuizManager.getLiveStatus("guild123", "channel123")).toBeUndefined();
      durableClientMock.getStatus = vi.fn().mockResolvedValue({ runtimeStatus: "Running", customStatus: "starting" });
      expect(await durableQuizManager.getLiveStatus("guild123", "channel123")).toBeUndefined();
    });

    it("returns undefined once the quiz has finished", async () => {
      durableClientMock.getStatus = vi.fn().mockResolvedValue({ runtimeStatus: "Completed", customStatus: { phase: "finished" } });
      expect(await durableQuizManager.getLiveStatus("guild123", "channel123")).toBeUndefined();
    });

    it("returns undefined when there is no instance", async () => {
      durableClientMock.getStatus = vi.fn().mockRejectedValue(new Error("404"));
      expect(await durableQuizManager.getLiveStatus("guild123", "channel123")).toBeUndefined();
      expect(await durableQuizManager.getLiveStatus("", "")).toBeUndefined();
    });
  });

  describe("stopQuiz", () => {
    const running = () => {
      durableClientMock.getStatus = vi.fn().mockResolvedValue({ runtimeStatus: "Running" });
    };

    it("does nothing without a channel, or when no quiz has run there", async () => {
      await durableQuizManager.stopQuiz("", "");
      // A channel that has never had a quiz has no instance at all.
      durableClientMock.getStatus = vi.fn().mockRejectedValue(new Error("404"));
      await durableQuizManager.stopQuiz("guild123", "channel123");
      expect(durableClientMock.raiseEvent).not.toHaveBeenCalled();
      expect(durableClientMock.terminate).not.toHaveBeenCalled();
    });

    it("does nothing when the quiz has already finished", async () => {
      durableClientMock.getStatus = vi.fn().mockResolvedValue({ runtimeStatus: "Completed" });
      await durableQuizManager.stopQuiz("guild123", "channel123");
      expect(durableClientMock.raiseEvent).not.toHaveBeenCalled();
    });

    it("should raise a cancelQuiz event", async () => {
      running();
      await durableQuizManager.stopQuiz("guild123", "channel123");
      expect(durableClientMock.raiseEvent).toHaveBeenCalledWith("guild123-channel123", "cancelQuiz", {});
    });

    it("should terminate the quiz if raising event fails, and not throw if that fails too", async () => {
      running();
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      durableClientMock.raiseEvent = vi.fn().mockRejectedValue(new Error("Error"));
      durableClientMock.terminate = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("gone"));

      await durableQuizManager.stopQuiz("guild123", "channel123");
      expect(durableClientMock.terminate).toHaveBeenCalledWith("guild123-channel123", "Quiz stopped");

      await expect(durableQuizManager.stopQuiz("guild123", "channel123")).resolves.toBeUndefined();
      expect(error).toHaveBeenCalledWith(expect.stringContaining("Failed to terminate"));
    });
  });

  describe("isQuizRunning", () => {
    it("is true only while the orchestration can still take events", async () => {
      expect(await durableQuizManager.isQuizRunning("", "")).toBe(false);
      durableClientMock.getStatus = vi.fn().mockResolvedValue({ runtimeStatus: "Pending" });
      expect(await durableQuizManager.isQuizRunning("guild123", "channel123")).toBe(true);
      durableClientMock.getStatus = vi.fn().mockResolvedValue({ runtimeStatus: "Failed" });
      expect(await durableQuizManager.isQuizRunning("guild123", "channel123")).toBe(false);
    });
  });

  describe("runQuiz", () => {
    it("should return if instanceId is missing", async () => {
      const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      await durableQuizManager.runQuiz(makeQuizState({ guildId: "", channelId: "" }));

      expect(consoleErrorSpy).toHaveBeenCalledWith("could not find a valid guild or channel id");
      expect(durableClientMock.startNew).not.toHaveBeenCalled();
    });

    it("should start a new quiz instance", async () => {
      const quizState = makeQuizState();
      await durableQuizManager.runQuiz(quizState);
      expect(durableClientMock.startNew).toHaveBeenCalledWith("QuizOrchestrator", {
        input: quizState,
        instanceId: "guild123-channel123",
      });
    });
  });

  describe("quizmaster events", () => {
    it("should return if instanceId is missing", async () => {
      const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      await durableQuizManager.nextQuizQuestion("", "");

      expect(consoleErrorSpy).toHaveBeenCalledWith("could not find a valid guild or channel id");
      expect(durableClientMock.raiseEvent).not.toHaveBeenCalled();
    });

    it("raises one event per control", async () => {
      await durableQuizManager.nextQuizQuestion("guild123", "channel123");
      await durableQuizManager.skipRound("guild123", "channel123");
      await durableQuizManager.extendTime("guild123", "channel123", 15);
      await durableQuizManager.pauseQuiz("guild123", "channel123");
      await durableQuizManager.resumeQuiz("guild123", "channel123");

      expect(vi.mocked(durableClientMock.raiseEvent).mock.calls).toEqual([
        ["guild123-channel123", "nextQuestion", {}, {}],
        ["guild123-channel123", "skipRound", {}, {}],
        ["guild123-channel123", "extendTime", { seconds: 15 }, {}],
        ["guild123-channel123", "pauseQuiz", {}, {}],
        ["guild123-channel123", "resumeQuiz", {}, {}],
      ]);
    });
  });
});
