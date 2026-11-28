import { describe, it, beforeEach, expect, vi } from "vitest";
import { QuizManagerFactoryManager } from "../../src/handlers/quizManagerFactoryManager.ts";
import { MockQuizManager } from "./mocks/mockQuizManager.ts";

describe("QuizManagerFactoryManager", () => {
  let factory: ReturnType<typeof vi.fn<() => MockQuizManager>>;
  let managers: QuizManagerFactoryManager;

  beforeEach(() => {
    factory = vi.fn(() => new MockQuizManager());
    managers = new QuizManagerFactoryManager(factory);
  });

  it("creates a quiz manager for a guild on first use", async () => {
    const manager = await managers.getQuizManager("guild123");
    expect(manager).toBeInstanceOf(MockQuizManager);
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it("returns the same quiz manager for the same guild", async () => {
    const first = await managers.getQuizManager("guild123");
    const second = await managers.getQuizManager("guild123");
    expect(first).toBe(second);
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it("creates separate quiz managers for different guilds", async () => {
    const first = await managers.getQuizManager("guild123");
    const second = await managers.getQuizManager("guild456");
    expect(first).not.toBe(second);
    expect(factory).toHaveBeenCalledTimes(2);
  });
});
