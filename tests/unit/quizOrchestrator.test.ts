import { describe, it, expect, vi, beforeEach } from "vitest";
import type { QuizRound, QuizState } from "../../src/handlers/quizState.interfaces.js";
import type { Question } from "../../src/question.interfaces.js";
import { QuizAdvanceMode } from "../../src/quizConfig.interfaces.js";
import { QuizEvent } from "../../src/handlers/quizEvents.js";

vi.mock("durable-functions", () => ({
  app: {
    orchestration: vi.fn(),
    activity: vi.fn(),
  },
  getClient: vi.fn(),
}));

vi.mock("../../src/handlers/quizStateManager.js", () => ({
  postQuestion: vi.fn(),
  sendQuestionSummary: vi.fn(),
  postInterQuestionMessage: vi.fn(),
  postRoundStart: vi.fn(),
  showRoundResults: vi.fn(),
  showFinalResults: vi.fn(),
}));

vi.mock("../../src/util/config.js", () => ({
  Config: {
    initialize: vi.fn(),
    rest: {},
    imageStorage: {},
  },
}));

import {
  QuizOrchestrator,
  PostQuestion,
  PostRoundStart,
  SendQuestionSummary,
  PostInterQuestionMessage,
  ShowRoundResults,
  ShowFinalResults,
} from "../../src/functions/QuizOrchestrator.js";
import {
  postQuestion,
  postRoundStart,
  sendQuestionSummary,
  postInterQuestionMessage,
  showRoundResults,
  showFinalResults,
} from "../../src/handlers/quizStateManager.js";
import { Config } from "../../src/util/config.js";

/** A fake durable task. The orchestrator only reads `isCompleted`, `result` and `cancel`. */
interface FakeTask {
  kind: "timer" | "event" | "activity" | "any";
  name?: string;
  input?: unknown;
  fireAt?: Date;
  tasks?: FakeTask[];
  isCompleted: boolean;
  result?: unknown;
  cancel?: ReturnType<typeof vi.fn>;
}

/** What wins the next race: the race's timer, or an external event with an optional payload. */
type Step = "timer" | { event: string; result?: unknown };

const startTime = new Date("2024-01-01T00:00:00Z");

function createQuestion(id: string, timeMs = 10000): Question {
  return {
    questionId: id,
    question: `Question ${id}?`,
    answers: [
      { answerId: `${id}-a1`, answer: "Answer 1" },
      { answerId: `${id}-a2`, answer: "Answer 2" },
    ],
    correctAnswerId: `${id}-a1`,
    questionShowTimeMs: timeMs,
  };
}

function createQuizState(rounds: QuizRound[], overrides: Partial<QuizState> = {}): QuizState {
  return {
    guildId: "guild1",
    channelId: "channel1",
    rounds,
    roundIndex: 0,
    currentQuestionId: undefined,
    roundScores: {},
    totalScores: {},
    answeredUsersForQuestion: [],
    correctUsersForQuestion: [],
    advanceMode: QuizAdvanceMode.Auto,
    summaryDurationMs: 5000,
    interQuestionMessages: [],
    ...overrides,
  };
}

const answer = (question: string, userId: string, correct: boolean): Step => ({
  event: QuizEvent.Answer,
  result: { userId, selectedAnswerId: `${question}-${correct ? "a1" : "a2"}` },
});
const next: Step = { event: QuizEvent.NextQuestion };
const skipRound: Step = { event: QuizEvent.SkipRound };
const cancel: Step = { event: QuizEvent.Cancel };

/**
 * Plays the orchestrator against a fake durable context. Every race is decided by the next step,
 * and every activity call is recorded with a copy of its input as it was at the time.
 */
function run(quiz: QuizState, steps: Step[]) {
  const timers: FakeTask[] = [];
  const events: FakeTask[] = [];
  const races: FakeTask[][] = [];
  const context = {
    df: {
      getInput: () => quiz,
      currentUtcDateTime: startTime,
      callActivity: (name: string, input: unknown): FakeTask => ({
        kind: "activity",
        name,
        input: structuredClone(input),
        isCompleted: false,
      }),
      createTimer: (fireAt: Date): FakeTask => {
        const timer: FakeTask = { kind: "timer", fireAt, isCompleted: false, cancel: vi.fn() };
        timers.push(timer);
        return timer;
      },
      waitForExternalEvent: (name: string): FakeTask => {
        const event: FakeTask = { kind: "event", name, isCompleted: false };
        events.push(event);
        return event;
      },
      Task: {
        any: (tasks: FakeTask[]): FakeTask => ({ kind: "any", tasks, isCompleted: false }),
      },
    },
  };

  const activities: { name: string; input: any }[] = [];
  const queue = [...steps];
  const gen = QuizOrchestrator(context as never);
  let state = gen.next();
  while (!state.done) {
    const value = state.value as FakeTask;
    if (value.kind === "activity") {
      activities.push({ name: value.name!, input: value.input });
      state = gen.next(undefined);
      continue;
    }

    const tasks = value.tasks!;
    races.push(tasks);
    const step = queue.shift();
    if (!step) {
      throw new Error(`No step left for a race between ${tasks.map((t) => t.name ?? t.kind).join(", ")}`);
    }

    const winner =
      step === "timer"
        ? tasks.find((t) => t.kind === "timer")
        : tasks.find((t) => t.kind === "event" && t.name === step.event);
    if (!winner) {
      throw new Error(`Step ${JSON.stringify(step)} is not in the race`);
    }

    winner.isCompleted = true;
    if (step !== "timer") {
      winner.result = step.result;
    }
    state = gen.next(winner);
  }

  return {
    activities,
    names: activities.map((a) => a.name),
    timers,
    events,
    races,
    remaining: queue,
    last: (name: string) => activities.filter((a) => a.name === name).at(-1)?.input,
  };
}

describe("QuizOrchestrator", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("game flow", () => {
    it("plays a single question round and finishes with the final results", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1")] }]);

      const result = run(quiz, ["timer"]);

      expect(result.names).toEqual([
        "PostRoundStart",
        "PostQuestion",
        "SendQuestionSummary",
        "ShowRoundResults",
        "ShowFinalResults",
      ]);
      expect(result.remaining).toEqual([]);
    });

    it("times each question by the round's question time, falling back to the question's own", () => {
      const quiz = createQuizState([
        { name: "Timed", questionTimeMs: 3000, questions: [createQuestion("q1", 10000)] },
        { name: "Own time", questions: [createQuestion("q2", 7000)] },
      ]);

      const result = run(quiz, ["timer", "timer", "timer"]);

      const fireTimes = result.timers.map((t) => t.fireAt!.getTime() - startTime.getTime());
      // Question 1, the pause after round 1, question 2.
      expect(fireTimes).toEqual([3000, 5000, 7000]);
    });

    it("scores one point for each user's first correct answer and ignores repeats", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1")] }]);

      const result = run(quiz, [
        answer("q1", "user1", true),
        answer("q1", "user2", false),
        answer("q1", "user1", false),
        "timer",
      ]);

      const summary = result.last("SendQuestionSummary");
      expect(summary.answeredUsersForQuestion).toEqual(["user1", "user2"]);
      expect(summary.correctUsersForQuestion).toEqual(["user1"]);
      expect(result.last("ShowRoundResults").roundScores).toEqual({ user1: 1, user2: 0 });
      expect(result.last("ShowFinalResults").totalScores).toEqual({ user1: 1, user2: 0 });
    });

    it("ignores an answer for a different question", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1")] }]);

      const result = run(quiz, [answer("other", "user1", true), "timer"]);

      expect(result.last("ShowFinalResults").totalScores).toEqual({});
    });

    it("ignores an event that is not an answer", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1")] }]);

      const result = run(quiz, [{ event: QuizEvent.Answer, result: "garbage" }, "timer"]);

      expect(result.last("ShowFinalResults").totalScores).toEqual({});
    });

    it("adds each round's scores to the game totals and resets the round scores", () => {
      const quiz = createQuizState([
        { name: "Round A", questions: [createQuestion("q1")] },
        { name: "Round B", questions: [createQuestion("q2")] },
      ]);

      const result = run(quiz, [
        answer("q1", "user1", true),
        "timer",
        "timer",
        answer("q2", "user2", true),
        answer("q2", "user1", true),
        "timer",
      ]);

      const roundResults = result.activities.filter((a) => a.name === "ShowRoundResults").map((a) => a.input);
      expect(roundResults[0].roundIndex).toBe(0);
      expect(roundResults[0].roundScores).toEqual({ user1: 1 });
      expect(roundResults[0].totalScores).toEqual({ user1: 1 });
      expect(roundResults[1].roundIndex).toBe(1);
      expect(roundResults[1].roundScores).toEqual({ user2: 1, user1: 1 });
      expect(roundResults[1].totalScores).toEqual({ user1: 2, user2: 1 });
      expect(result.names.filter((n) => n === "PostRoundStart")).toHaveLength(2);
    });

    it("skips empty rounds and questions without text", () => {
      const blank = { ...createQuestion("blank"), question: "" };
      const quiz = createQuizState([
        { name: "Empty", questions: [] },
        { name: "Bank", questions: [blank, createQuestion("q1")] },
      ]);

      const result = run(quiz, ["timer"]);

      expect(result.names.filter((n) => n === "PostQuestion")).toHaveLength(1);
      expect(result.last("PostQuestion").currentQuestionId).toBe("q1");
      expect(result.last("PostRoundStart").roundIndex).toBe(1);
    });

    it("posts inter-question messages between questions, cycling through them", () => {
      const quiz = createQuizState(
        [{ name: "Bank", questions: [createQuestion("q1"), createQuestion("q2"), createQuestion("q3")] }],
        {
          interQuestionMessages: [
            { messageId: "m1", content: "One" },
            { messageId: "m2", content: "Two" },
          ],
        },
      );

      const result = run(quiz, ["timer", "timer", "timer", "timer", "timer"]);

      const messages = result.activities.filter((a) => a.name === "PostInterQuestionMessage");
      expect(messages.map((m) => m.input.message.messageId)).toEqual(["m1", "m2"]);
      expect(messages[0]!.input.channelId).toBe("channel1");
    });
  });

  describe("quizmaster controls", () => {
    it("stops without results when cancelled during a question, and cancels the question timer", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1")] }]);

      const result = run(quiz, [cancel]);

      expect(result.names).toEqual(["PostRoundStart", "PostQuestion"]);
      expect(result.timers[0]!.cancel).toHaveBeenCalled();
    });

    it("closes the question early on next and still reveals the answer", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1"), createQuestion("q2")] }]);

      const result = run(quiz, [next, "timer", "timer"]);

      expect(result.names.filter((n) => n === "SendQuestionSummary")).toHaveLength(2);
      expect(result.timers[0]!.cancel).toHaveBeenCalled();
    });

    it("ends the round on skip_round during a question and moves to the next round", () => {
      const quiz = createQuizState([
        { name: "Round A", questions: [createQuestion("q1"), createQuestion("q2")] },
        { name: "Round B", questions: [createQuestion("q3")] },
      ]);

      const result = run(quiz, [skipRound, "timer", "timer"]);

      const shown = result.activities.filter((a) => a.name === "PostQuestion").map((a) => a.input.currentQuestionId);
      expect(shown).toEqual(["q1", "q3"]);
      expect(result.names.filter((n) => n === "ShowRoundResults")).toHaveLength(2);
      expect(result.names.at(-1)).toBe("ShowFinalResults");
    });

    it("ends the round on skip_round during the pause between questions", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1"), createQuestion("q2")] }]);

      const result = run(quiz, ["timer", skipRound]);

      expect(result.names.filter((n) => n === "PostQuestion")).toHaveLength(1);
      expect(result.names.slice(-2)).toEqual(["ShowRoundResults", "ShowFinalResults"]);
      expect(result.timers[1]!.cancel).toHaveBeenCalled();
    });

    it("stops without final results when cancelled between questions", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1"), createQuestion("q2")] }]);

      const result = run(quiz, ["timer", cancel]);

      expect(result.names).not.toContain("ShowFinalResults");
      expect(result.names.at(-1)).toBe("SendQuestionSummary");
    });

    it("stops without final results when cancelled between rounds", () => {
      const quiz = createQuizState([
        { name: "Round A", questions: [createQuestion("q1")] },
        { name: "Round B", questions: [createQuestion("q2")] },
      ]);

      const result = run(quiz, ["timer", cancel]);

      expect(result.names.at(-1)).toBe("ShowRoundResults");
    });

    it("waits for the quizmaster between questions and rounds in manual mode, with no pause timer", () => {
      const quiz = createQuizState(
        [
          { name: "Round A", questions: [createQuestion("q1"), createQuestion("q2")] },
          { name: "Round B", questions: [createQuestion("q3")] },
        ],
        { advanceMode: QuizAdvanceMode.Manual },
      );

      const result = run(quiz, ["timer", next, "timer", next, "timer"]);

      // Only the three question timers exist; the pauses wait on events alone.
      expect(result.timers).toHaveLength(3);
      expect(result.races[1]!.some((t) => t.kind === "timer")).toBe(false);
      expect(result.names.at(-1)).toBe("ShowFinalResults");
    });

    it("keeps an unanswered next event for the following wait instead of creating another", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1"), createQuestion("q2")] }]);

      const result = run(quiz, ["timer", "timer", "timer"]);

      // One wait per event name is enough while none of them has fired.
      const nextWaits = result.events.filter((e) => e.name === QuizEvent.NextQuestion);
      expect(nextWaits).toHaveLength(1);
      expect(result.races.every((race) => race.includes(nextWaits[0]!))).toBe(true);
    });

    it("waits for a new next event after one has been acted on", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1"), createQuestion("q2")] }]);

      const result = run(quiz, [next, "timer", "timer"]);

      expect(result.events.filter((e) => e.name === QuizEvent.NextQuestion)).toHaveLength(2);
    });
  });

  describe("activities", () => {
    const question = createQuestion("q1");
    const roundQuiz = () =>
      createQuizState([{ name: "Bank", questions: [createQuestion("q0"), question] }], {
        currentQuestionId: "q1",
      });

    it("PostRoundStart announces the round", async () => {
      const input = roundQuiz();
      await PostRoundStart(input, {} as never);
      expect(Config.initialize).toHaveBeenCalled();
      expect(postRoundStart).toHaveBeenCalledWith(Config.rest, input);
    });

    it("PostQuestion posts the current question", async () => {
      const input = roundQuiz();
      await PostQuestion(input, { invocationId: "inv-1" } as never);
      expect(postQuestion).toHaveBeenCalledWith(Config.rest, Config.imageStorage, "channel1", "inv-1", question);
    });

    it("PostQuestion logs and returns when the question is not in the round", async () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      await PostQuestion({ ...roundQuiz(), currentQuestionId: "missing" }, { invocationId: "inv-1" } as never);
      expect(postQuestion).not.toHaveBeenCalled();
      expect(spy).toHaveBeenCalled();
      spy.mockRestore();
    });

    it("SendQuestionSummary passes the question number within the round", async () => {
      const input = roundQuiz();
      await SendQuestionSummary(input, {} as never);
      expect(sendQuestionSummary).toHaveBeenCalledWith(Config.rest, Config.imageStorage, question, input, 2);
    });

    it("SendQuestionSummary logs and returns when the question is not in the round", async () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      await SendQuestionSummary({ ...roundQuiz(), currentQuestionId: undefined }, {} as never);
      expect(sendQuestionSummary).not.toHaveBeenCalled();
      spy.mockRestore();
    });

    it("PostInterQuestionMessage posts the message", async () => {
      const message = { messageId: "m1", content: "Fact" };
      await PostInterQuestionMessage({ channelId: "channel1", message }, {} as never);
      expect(postInterQuestionMessage).toHaveBeenCalledWith(Config.rest, "channel1", message);
    });

    it("ShowRoundResults posts the round results", async () => {
      const input = roundQuiz();
      await ShowRoundResults(input, {} as never);
      expect(showRoundResults).toHaveBeenCalledWith(Config.rest, input);
    });

    it("ShowFinalResults posts the final results", async () => {
      const input = roundQuiz();
      await ShowFinalResults(input, {} as never);
      expect(showFinalResults).toHaveBeenCalledWith(Config.rest, input);
    });
  });
});
