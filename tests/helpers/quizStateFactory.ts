import { createQuizState, type QuizState } from "../../src/handlers/quizState.interfaces.ts";
import { defaultQuizConfig } from "../../src/quizConfig.interfaces.ts";

/**
 * Creates a quiz state for tests, with defaults for everything not given.
 *
 * @param overrides - Fields to set.
 * @returns The quiz state.
 */
export function makeQuizState(overrides: Partial<QuizState> = {}): QuizState {
  return {
    ...createQuizState({
      guildId: "guild123",
      channelId: "channel123",
      bankName: "bank1",
      startedAt: "2026-11-28T12:00:00.000Z",
      locale: "en",
      rounds: [],
      spareQuestions: [],
      displayOrders: {},
      advanceMode: "auto",
      format: "classic",
      rules: { ...defaultQuizConfig.scoring },
      teamRoleIds: [],
      summaryDurationMs: 5000,
      interQuestionMessages: [],
    }),
    ...overrides,
  };
}
