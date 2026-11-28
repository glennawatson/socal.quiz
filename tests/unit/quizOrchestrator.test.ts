import { describe, it, expect, vi, beforeEach } from "vitest";
import type { QuizRound, QuizState } from "../../src/handlers/quizState.interfaces.ts";
import type { Question } from "../../src/question.interfaces.ts";
import { QuizAdvanceMode } from "../../src/quizConfig.interfaces.ts";
import { QuizEvent } from "../../src/handlers/quizEvents.ts";
import { makeQuizState } from "../helpers/quizStateFactory.ts";

vi.mock("durable-functions", () => ({
  app: {
    orchestration: vi.fn(),
    activity: vi.fn(),
  },
  input: { durableClient: vi.fn(() => ({ type: "durableClient" })) },
  RetryOptions: vi.fn(function (this: Record<string, number>, first: number, attempts: number) {
    this["firstRetryIntervalInMilliseconds"] = first;
    this["maxNumberOfAttempts"] = attempts;
  }),
  getClient: vi.fn(),
}));

vi.mock("../../src/handlers/quizStateManager.ts", () => ({
  postQuestion: vi.fn(),
  updateQuestionStatus: vi.fn(),
  closeQuestion: vi.fn(),
  sendQuestionSummary: vi.fn(),
  revealToPlayers: vi.fn(),
  postInterQuestionMessage: vi.fn(),
  postRoundStart: vi.fn(),
  postTieBreak: vi.fn(),
  showRoundResults: vi.fn(),
  showFinalResults: vi.fn(),
}));

vi.mock("../../src/handlers/gameRecorder.ts", () => ({ recordGame: vi.fn() }));

vi.mock("../../src/util/config.ts", () => ({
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
  UpdateQuestionStatus,
  CloseQuestion,
  RevealToPlayers,
  PostTieBreak,
  RecordGame,
  StatusRefreshMs,
} from "../../src/functions/QuizOrchestrator.ts";
import {
  closeQuestion,
  postQuestion,
  postRoundStart,
  postTieBreak,
  revealToPlayers,
  sendQuestionSummary,
  postInterQuestionMessage,
  showRoundResults,
  showFinalResults,
  updateQuestionStatus,
} from "../../src/handlers/quizStateManager.ts";
import { recordGame } from "../../src/handlers/gameRecorder.ts";
import { Config } from "../../src/util/config.ts";
import * as df from "durable-functions";

/** The activities registered when the module loaded, before any test clears the mocks. */
const activityRegistrations = [...vi.mocked(df.app.activity).mock.calls] as [string, unknown][];

/** A fake durable task. The orchestrator only reads `result` and calls `cancel`. */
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

/**
 * What wins the next race: the race's first timer (the question's timer, or the pause), the second timer
 * (the answer count refresh), or an external event with an optional payload, arriving `afterMs` into the wait.
 */
type Step = "timer" | "tick" | { event: string; result?: unknown; afterMs?: number };

const startTime = new Date("2024-01-01T00:00:00Z").getTime();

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
  return makeQuizState({ guildId: "guild1", channelId: "channel1", rounds, ...overrides });
}

const answer = (question: string, userId: string, correct: boolean, afterMs = 0): Step => ({
  event: QuizEvent.Answer,
  result: { userId, questionId: question, selectedAnswerId: `${question}-${correct ? "a1" : "a2"}`, token: `tok-${userId}` },
  afterMs,
});
const next: Step = { event: QuizEvent.NextQuestion };
const skipRound: Step = { event: QuizEvent.SkipRound };
const cancel: Step = { event: QuizEvent.Cancel };

/**
 * Plays the orchestrator against a fake durable context. Every race is decided by the next step, the clock moves
 * to when the winner fires, and every activity call is recorded with a copy of its input as it was at the time.
 */
function run(quiz: QuizState, steps: Step[]) {
  const timers: FakeTask[] = [];
  const events: FakeTask[] = [];
  const races: FakeTask[][] = [];
  const statuses: { phase: string }[] = [];
  let now = startTime;
  const context = {
    df: {
      getInput: () => quiz,
      get currentUtcDateTime() {
        return new Date(now);
      },
      setCustomStatus: (status: { phase: string }) => statuses.push(structuredClone(status)),
      callActivityWithRetry: (name: string, _retry: unknown, input: unknown): FakeTask => ({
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
    // The fake context hands out FakeTasks, so every yielded task is one.
    const value = state.value as unknown as FakeTask;
    if (value.kind === "activity") {
      activities.push({ name: value.name!, input: value.input });
      state = gen.next(value.name === "PostQuestion" ? { messageId: `msg-${activities.length}`, imageUrl: "img" } : undefined);
      continue;
    }

    const tasks = value.tasks!;
    races.push(tasks);
    const step = queue.shift();
    if (!step) {
      throw new Error(`No step left for a race between ${tasks.map((t) => t.name ?? t.kind).join(", ")}`);
    }

    const raceTimers = tasks.filter((t) => t.kind === "timer");
    const winner =
      step === "timer"
        ? raceTimers[0]
        : step === "tick"
          ? raceTimers[1]
          : tasks.find((t) => t.kind === "event" && t.name === step.event);
    if (!winner) {
      throw new Error(`Step ${JSON.stringify(step)} is not in the race`);
    }

    if (winner.kind === "timer") {
      now = winner.fireAt!.getTime();
    } else if (typeof step === "object") {
      now += step.afterMs ?? 0;
      winner.result = step.result;
    }
    winner.isCompleted = true;
    state = gen.next(winner);
  }

  return {
    activities,
    names: activities.map((a) => a.name),
    timers,
    events,
    races,
    statuses,
    remaining: queue,
    all: (name: string) => activities.filter((a) => a.name === name).map((a) => a.input),
    last: (name: string) => activities.filter((a) => a.name === name).at(-1)?.input,
  };
}

describe("QuizOrchestrator", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("game flow", () => {
    it("plays a single question round and finishes with the final results and the game record", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1")] }]);

      const result = run(quiz, ["timer"]);

      expect(result.names).toEqual([
        "PostRoundStart",
        "PostQuestion",
        "CloseQuestion",
        "SendQuestionSummary",
        "ShowRoundResults",
        "ShowFinalResults",
        "RecordGame",
      ]);
      expect(result.remaining).toEqual([]);
      expect(result.last("CloseQuestion").questionMessageId).toBe("msg-2");
      expect(result.statuses.at(-1)!.phase).toBe("finished");
    });

    it("times each question by the round's question time, falling back to the question's own", () => {
      const quiz = createQuizState([
        { name: "Timed", questionTimeMs: 3000, questions: [createQuestion("q1", 10000)] },
        { name: "Own time", questions: [createQuestion("q2", 7000)] },
      ]);

      const result = run(quiz, ["timer", "timer", "timer"]);

      const questionTimers = result.races.filter((race) => race.some((t) => t.name === QuizEvent.Answer)).map((race) => race[0]!);
      expect(questionTimers.map((t) => t.fireAt!.getTime() - startTime)).toEqual([3000, 3000 + 5000 + 7000]);
      expect(result.last("PostQuestion").questionEndsAt).toBe(startTime + 3000 + 5000 + 7000);
    });

    it("scores each player's first correct answer and ignores repeats", () => {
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
      expect(result.last("ShowRoundResults").roundScores).toEqual({ user1: 100, user2: 0 });
      expect(result.last("ShowFinalResults").totalScores).toEqual({ user1: 100, user2: 0 });
    });

    it("gives faster answers more points with the speed bonus, not counting a pause", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1", 10000)] }], {
        rules: { speedBonus: true, streakBonus: false, confidence: false, tieBreaker: false },
      });

      const result = run(quiz, [
        answer("q1", "fast", true, 0),
        { event: QuizEvent.Pause, afterMs: 1000 },
        { event: QuizEvent.Resume, afterMs: 60_000 },
        answer("q1", "slow", true, 4000),
        "timer",
      ]);

      // "slow" answered 5 seconds of open time into a 10-second question, so scores three quarters.
      expect(result.last("ShowFinalResults").totalScores).toEqual({ fast: 100, slow: 75 });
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

    it("adds each round's scores to the game totals, with the round's multiplier", () => {
      const quiz = createQuizState([
        { name: "Round A", questions: [createQuestion("q1")] },
        { name: "Round B", pointsMultiplier: 2, questions: [createQuestion("q2")] },
      ]);

      const result = run(quiz, [
        answer("q1", "user1", true),
        "timer",
        "timer",
        answer("q2", "user2", true),
        answer("q2", "user1", true),
        "timer",
      ]);

      const roundResults = result.all("ShowRoundResults");
      expect(roundResults[0].roundIndex).toBe(0);
      expect(roundResults[0].roundScores).toEqual({ user1: 100 });
      expect(roundResults[0].totalScores).toEqual({ user1: 100 });
      expect(roundResults[1].roundIndex).toBe(1);
      expect(roundResults[1].roundScores).toEqual({ user2: 200, user1: 200 });
      expect(roundResults[1].totalScores).toEqual({ user1: 300, user2: 200 });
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

      const messages = result.all("PostInterQuestionMessage");
      expect(messages.map((m) => m.message.messageId)).toEqual(["m1", "m2"]);
      expect(messages[0]!.channelId).toBe("channel1");
    });

    it("reveals privately only when players answered with a token", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1"), createQuestion("q2")] }]);
      const result = run(quiz, [answer("q1", "user1", true), "timer", "timer", "timer"]);
      expect(result.names.filter((n) => n === "RevealToPlayers")).toHaveLength(1);
      expect(result.last("RevealToPlayers").answers[0].token).toBe("tok-user1");
    });
  });

  describe("live updates", () => {
    it("refreshes the answer count only when it has changed", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1", 30000)] }]);

      const result = run(quiz, ["tick", answer("q1", "user1", true), "tick", "tick", "timer"]);

      expect(result.names.filter((n) => n === "UpdateQuestionStatus")).toHaveLength(1);
      expect(result.last("UpdateQuestionStatus").answers).toHaveLength(1);
      // Each refresh timer that fires is replaced, and the last one is cancelled when the question closes.
      const refreshTimers = result.timers.filter((t) => t.fireAt!.getTime() % StatusRefreshMs === 0 && t !== result.timers[0]);
      expect(refreshTimers.at(-1)!.cancel).toHaveBeenCalled();
    });

    it("adds time when the quizmaster extends the question", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1", 10000)] }]);

      const result = run(quiz, [{ event: QuizEvent.Extend, result: { seconds: 15 } }, "timer"]);

      expect(result.timers[0]!.cancel).toHaveBeenCalled();
      expect(result.last("UpdateQuestionStatus").questionEndsAt).toBe(startTime + 25000);
      expect(result.races[1]![0]!.fireAt!.getTime()).toBe(startTime + 25000);
    });

    it("caps an extend and defaults it to ten seconds", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1", 10000)] }]);
      const result = run(quiz, [
        { event: QuizEvent.Extend, result: { seconds: 9999 } },
        { event: QuizEvent.Extend, result: {} },
        "timer",
      ]);
      expect(result.last("UpdateQuestionStatus").questionEndsAt).toBe(startTime + 10000 + 120000 + 10000);
    });

    it("pauses the clock and resumes with the time that was left", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1", 10000)] }]);

      const result = run(quiz, [
        { event: QuizEvent.Pause, afterMs: 4000 },
        { event: QuizEvent.Resume, afterMs: 30000 },
        "timer",
      ]);

      const updates = result.all("UpdateQuestionStatus");
      expect(updates[0].paused).toBe(true);
      expect(updates[1].paused).toBe(false);
      expect(updates[1].questionEndsAt).toBe(startTime + 4000 + 30000 + 6000);
      // While paused only the quizmaster's events are waited on.
      expect(result.races[1]!.some((t) => t.kind === "timer")).toBe(false);
      expect(result.statuses.map((s) => s.phase)).toContain("paused");
    });

    it("can stop or move on while paused", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1"), createQuestion("q2")] }]);
      const stopped = run(quiz, [{ event: QuizEvent.Pause }, cancel]);
      // The question is closed so its buttons stop working, but nothing is revealed or scored.
      expect(stopped.names.slice(-1)).toEqual(["CloseQuestion"]);
      expect(stopped.names).not.toContain("SendQuestionSummary");

      const moved = run(createQuizState([{ name: "Bank", questions: [createQuestion("q1")] }]), [{ event: QuizEvent.Pause }, next]);
      expect(moved.names).toContain("SendQuestionSummary");

      const skipped = run(
        createQuizState([
          { name: "A", questions: [createQuestion("q1"), createQuestion("q2")] },
          { name: "B", questions: [createQuestion("q3")] },
        ]),
        [{ event: QuizEvent.Pause }, skipRound, "timer", "timer"],
      );
      expect(skipped.all("PostQuestion").map((q) => q.currentQuestionId)).toEqual(["q1", "q3"]);
    });
  });

  describe("formats", () => {
    it("ends a last-one-standing game once one player is left", () => {
      const quiz = createQuizState(
        [
          { name: "A", questions: [createQuestion("q1"), createQuestion("q2")] },
          { name: "B", questions: [createQuestion("q3")] },
        ],
        { format: "lastStanding" },
      );

      const result = run(quiz, [answer("q1", "user1", true), answer("q1", "user2", false), "timer"]);

      expect(result.last("SendQuestionSummary").lastEliminated).toEqual(["user2"]);
      expect(result.names.filter((n) => n === "PostQuestion")).toHaveLength(1);
      expect(result.names.slice(-3)).toEqual(["ShowRoundResults", "ShowFinalResults", "RecordGame"]);
    });

    it("plays a sudden-death question between tied leaders, and the fastest right answer wins", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1")] }], {
        rules: { speedBonus: false, streakBonus: false, confidence: false, tieBreaker: true },
        spareQuestions: [createQuestion("spare")],
      });

      const result = run(quiz, [
        answer("q1", "user1", true),
        answer("q1", "user2", true),
        "timer",
        answer("spare", "user3", true, 100),
        answer("spare", "user2", true, 200),
        answer("spare", "user1", true, 300),
        "timer",
      ]);

      expect(result.last("PostTieBreak").onlyUserIds).toEqual(["user1", "user2"]);
      const final = result.last("ShowFinalResults");
      expect(final.tieBreakWinner).toBe("user2");
      expect(final.totalScores).toEqual({ user1: 100, user2: 101 });
      expect(final.onlyUserIds).toBeUndefined();
    });

    it("leaves the tie standing when nobody gets the sudden-death question right", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1")] }], {
        rules: { speedBonus: false, streakBonus: false, confidence: false, tieBreaker: true },
        spareQuestions: [createQuestion("spare")],
      });
      const result = run(quiz, [answer("q1", "user1", true), answer("q1", "user2", true), "timer", answer("spare", "user1", false), "timer"]);
      const final = result.last("ShowFinalResults");
      expect(final.tieBreakWinner).toBeUndefined();
      expect(final.totalScores).toEqual({ user1: 100, user2: 100 });
    });

    it("stops without final results when the sudden-death question is cancelled", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1")] }], {
        rules: { speedBonus: false, streakBonus: false, confidence: false, tieBreaker: true },
        spareQuestions: [createQuestion("spare")],
      });
      const result = run(quiz, [answer("q1", "user1", true), answer("q1", "user2", true), "timer", cancel]);
      expect(result.names).not.toContain("ShowFinalResults");
      expect(result.names.slice(-2)).toEqual(["PostQuestion", "CloseQuestion"]);
    });

    it("skips the tie-breaker when there is no spare question", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1")] }], {
        rules: { speedBonus: false, streakBonus: false, confidence: false, tieBreaker: true },
      });
      const result = run(quiz, [answer("q1", "user1", true), answer("q1", "user2", true), "timer"]);
      expect(result.names).not.toContain("PostTieBreak");
    });
  });

  describe("controls sent at the wrong moment", () => {
    it("drops a pause, resume or extend sent between questions instead of applying it to the next question", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1"), createQuestion("q2")] }]);
      const result = run(quiz, [
        "timer",
        { event: QuizEvent.Pause },
        { event: QuizEvent.Resume },
        { event: QuizEvent.Extend, result: { seconds: 30 } },
        "timer",
        "timer",
      ]);
      expect(result.statuses.map((s) => s.phase)).not.toContain("paused");
      expect(result.names.filter((n) => n === "PostQuestion")).toHaveLength(2);
    });

    it("drops a resume sent while a question is running, so it cannot end the next pause at once", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1")] }]);
      const result = run(quiz, [{ event: QuizEvent.Resume }, { event: QuizEvent.Pause }, cancel]);
      // The pause waited for a new resume rather than taking the stray one.
      expect(result.statuses.at(-1)?.phase).toBe("paused");
    });

    it("skips the next round when /skip_round is used while the round results are showing", () => {
      const quiz = createQuizState([
        { name: "A", questions: [createQuestion("q1")] },
        { name: "B", questions: [createQuestion("q2")] },
        { name: "C", questions: [createQuestion("q3")] },
      ]);
      const result = run(quiz, ["timer", skipRound, "timer"]);
      expect(result.all("PostQuestion").map((q) => q.currentQuestionId)).toEqual(["q1", "q3"]);
    });
  });

  describe("player corrections", () => {
    const correct = (result: unknown): Step => ({ event: QuizEvent.Correct, result });

    it("applies a fix during a question without closing it, and shows it live", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1")] }]);
      const result = run(quiz, [correct({ userId: "user9", kind: "add", points: 40 }), answer("q1", "user1", true), "timer"]);

      expect(result.names.filter((n) => n === "PostQuestion")).toHaveLength(1);
      expect(result.statuses.some((s) => (s as unknown as { leaders: { userId: string }[] }).leaders.some((l) => l.userId === "user9"))).toBe(true);
      expect(result.last("ShowFinalResults").totalScores).toEqual({ user1: 100, user9: 40 });
    });

    it("applies fixes between questions and between rounds without moving on", () => {
      const quiz = createQuizState([
        { name: "A", questions: [createQuestion("q1"), createQuestion("q2")] },
        { name: "B", questions: [createQuestion("q3")] },
      ]);
      const result = run(quiz, [
        answer("q1", "user1", true),
        "timer",
        correct({ userId: "user1", kind: "set", points: 500 }),
        "timer",
        "timer",
        correct({ userId: "user1", kind: "add", points: 1 }),
        "timer",
        "timer",
      ]);

      expect(result.all("PostQuestion").map((q) => q.currentQuestionId)).toEqual(["q1", "q2", "q3"]);
      // Set to 500 mid-round, the round's 100 then joined the total; one more point was added between rounds.
      expect(result.last("ShowFinalResults").totalScores).toEqual({ user1: 501 });
    });

    it("ignores a fix that is not valid", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1"), createQuestion("q2")] }]);
      const result = run(quiz, [correct({ kind: "add" }), "timer", correct("garbage"), "timer", "timer"]);
      expect(result.last("ShowFinalResults").totalScores).toEqual({});
    });

    it("clears the round once it is in the totals, so the standings between rounds count it once", () => {
      const quiz = createQuizState([
        { name: "A", questions: [createQuestion("q1")] },
        { name: "B", questions: [createQuestion("q2")] },
      ]);
      const result = run(quiz, [answer("q1", "user1", true), "timer", "timer", "timer"]);
      const between = result.statuses.filter((s) => s.phase === "between")[0] as unknown as { leaders: { score: number }[] };
      expect(between.leaders).toEqual([{ userId: "user1", score: 100 }]);
    });
  });

  describe("quizmaster controls", () => {
    it("stops without results when cancelled during a question, and cancels both timers", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1")] }]);

      const result = run(quiz, [cancel]);

      // Closing the question disables its buttons, so nobody keeps answering a game that has stopped.
      expect(result.names).toEqual(["PostRoundStart", "PostQuestion", "CloseQuestion"]);
      expect(result.timers[0]!.cancel).toHaveBeenCalled();
      expect(result.timers[1]!.cancel).toHaveBeenCalled();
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

      expect(result.all("PostQuestion").map((q) => q.currentQuestionId)).toEqual(["q1", "q3"]);
      expect(result.names.filter((n) => n === "ShowRoundResults")).toHaveLength(2);
      expect(result.names.at(-2)).toBe("ShowFinalResults");
    });

    it("ends the round on skip_round during the pause between questions", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1"), createQuestion("q2")] }]);

      const result = run(quiz, ["timer", skipRound]);

      expect(result.names.filter((n) => n === "PostQuestion")).toHaveLength(1);
      expect(result.names.slice(-3)).toEqual(["ShowRoundResults", "ShowFinalResults", "RecordGame"]);
      expect(result.timers.at(-1)!.cancel).toHaveBeenCalled();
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

      expect(result.races[1]!.some((t) => t.kind === "timer")).toBe(false);
      expect(result.races[3]!.some((t) => t.kind === "timer")).toBe(false);
      expect(result.names.at(-2)).toBe("ShowFinalResults");
    });

    it("keeps an unanswered next event for the following wait instead of creating another", () => {
      const quiz = createQuizState([{ name: "Bank", questions: [createQuestion("q1"), createQuestion("q2")] }]);

      const result = run(quiz, ["timer", "timer", "timer"]);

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
      createQuizState([{ name: "Bank", questions: [createQuestion("q0"), question] }], { currentQuestionId: "q1" });

    it("PostRoundStart announces the round", async () => {
      const input = roundQuiz();
      await PostRoundStart(input, {} as never);
      expect(Config.initialize).toHaveBeenCalled();
      expect(postRoundStart).toHaveBeenCalledWith(Config.rest, input);
    });

    it("PostQuestion posts the current question and returns what was posted", async () => {
      vi.mocked(postQuestion).mockResolvedValue({ messageId: "m" });
      const input = roundQuiz();
      expect(await PostQuestion(input, {} as never)).toEqual({ messageId: "m" });
      expect(postQuestion).toHaveBeenCalledWith(Config.rest, Config.imageStorage, input, question, 2);
    });

    it("PostQuestion logs and returns when the question is not in the round", async () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      expect(await PostQuestion({ ...roundQuiz(), currentQuestionId: "missing" }, {} as never)).toBeUndefined();
      expect(postQuestion).not.toHaveBeenCalled();
      expect(spy).toHaveBeenCalled();
      spy.mockRestore();
    });

    it("UpdateQuestionStatus and CloseQuestion edit the current question", async () => {
      const input = roundQuiz();
      await UpdateQuestionStatus(input, {} as never);
      await CloseQuestion(input, {} as never);
      await UpdateQuestionStatus({ ...input, currentQuestionId: undefined }, {} as never);
      await CloseQuestion({ ...input, currentQuestionId: undefined }, {} as never);
      await RevealToPlayers({ ...input, currentQuestionId: undefined }, {} as never);
      expect(closeQuestion).toHaveBeenCalledTimes(1);
      expect(revealToPlayers).not.toHaveBeenCalled();
      expect(updateQuestionStatus).toHaveBeenCalledTimes(1);
      expect(updateQuestionStatus).toHaveBeenCalledWith(Config.rest, input, question, 2);
      expect(closeQuestion).toHaveBeenCalledWith(Config.rest, input, question, 2);
    });

    it("logs a failed step the game can do without, instead of failing and ending the game", async () => {
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      vi.mocked(updateQuestionStatus).mockRejectedValueOnce(new Error("Discord 500"));
      await expect(UpdateQuestionStatus(roundQuiz(), {} as never)).resolves.toBeUndefined();
      expect(error).toHaveBeenCalledWith(expect.stringContaining("UpdateQuestionStatus failed; the game carries on"));
      error.mockRestore();
    });

    it("registers every activity with the Durable client input that getClient needs", () => {
      const names = activityRegistrations.map(([name]) => name);
      expect(names).toEqual(expect.arrayContaining(["PostQuestion", "RecordGame", "CloseQuestion"]));
      for (const [, options] of activityRegistrations) {
        expect(options).toMatchObject({ extraInputs: [{ type: "durableClient" }] });
      }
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

    it("RevealToPlayers, PostTieBreak and RecordGame pass the state on", async () => {
      const input = roundQuiz();
      await RevealToPlayers(input, {} as never);
      await PostTieBreak(input, {} as never);
      await RecordGame(input, {} as never);
      expect(revealToPlayers).toHaveBeenCalledWith(Config.rest, input, question);
      expect(postTieBreak).toHaveBeenCalledWith(Config.rest, input);
      expect(recordGame).toHaveBeenCalledWith(input);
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
