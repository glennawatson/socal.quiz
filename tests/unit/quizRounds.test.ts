import { describe, expect, it } from "vitest";
import { buildRounds, parseQuestionSelection, prepareAnswers, shuffle } from "../../src/handlers/quizRounds.js";
import type { Question } from "../../src/question.interfaces.js";

const question = (id: string, extra: Partial<Question> = {}): Question => ({
  questionId: id,
  question: `${id}?`,
  answers: [{ answerId: `${id}-a`, answer: "A" }],
  correctAnswerId: `${id}-a`,
  questionShowTimeMs: 10000,
  ...extra,
});

const bank = [question("q1"), question("q2"), question("q3"), question("q4")];

/** A seeded sequence so shuffles are repeatable. */
function sequence(...values: number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length] ?? 0;
}

describe("parseQuestionSelection", () => {
  it("reads numbers and ranges in the order given, without repeats", () => {
    expect(parseQuestionSelection("3, 1-2, 2", 4)).toEqual({ ok: true, questionNumbers: [3, 1, 2] });
  });

  it("allows spaces around a range", () => {
    expect(parseQuestionSelection("2 - 4", 4)).toEqual({ ok: true, questionNumbers: [2, 3, 4] });
  });

  it("rejects text that is not a number or range", () => {
    expect(parseQuestionSelection("1,two", 4)).toEqual({
      ok: false,
      error: '"two" is not a question number or range like 2-5.',
    });
  });

  it("rejects numbers outside the bank and backwards ranges", () => {
    expect(parseQuestionSelection("0", 4).ok).toBe(false);
    expect(parseQuestionSelection("5", 4).ok).toBe(false);
    expect(parseQuestionSelection("3-1", 4)).toEqual({
      ok: false,
      error: '"3-1" is outside the bank, which has questions 1 to 4.',
    });
  });

  it("rejects an empty selection", () => {
    expect(parseQuestionSelection(" , ", 4)).toEqual({
      ok: false,
      error: "Select at least one question, for example 1,3,5-7.",
    });
  });
});

describe("shuffle", () => {
  it("returns a reordered copy with the same items", () => {
    const items = [1, 2, 3, 4];
    const shuffled = shuffle(items, sequence(0));
    expect(shuffled).not.toBe(items);
    expect(shuffled.toSorted()).toEqual(items);
    expect(shuffled).toEqual([2, 3, 4, 1]);
  });
});

describe("buildRounds", () => {
  const rounds = [
    { name: "Easy", questionIds: ["q1", "q2"], questionTimeMs: 20000 },
    { name: "Hard", questionIds: ["q4", "missing"], pointsMultiplier: 2 },
    { name: "Empty", questionIds: [] },
  ];

  it("plays the whole bank as one round named after it when no rounds are set up", () => {
    expect(buildRounds({ questions: bank, roundConfigs: [], bankName: "Trivia" })).toEqual({
      ok: true,
      rounds: [{ name: "Trivia", questions: bank }],
      spareQuestions: [],
    });
  });

  it("builds the configured rounds, dropping missing questions and empty rounds, and keeps the rest spare", () => {
    const result = buildRounds({ questions: bank, roundConfigs: rounds, bankName: "Trivia" });

    expect(result).toEqual({
      ok: true,
      rounds: [
        { name: "Easy", questionTimeMs: 20000, pointsMultiplier: undefined, questions: [bank[0], bank[1]] },
        { name: "Hard", questionTimeMs: undefined, pointsMultiplier: 2, questions: [bank[3]] },
      ],
      spareQuestions: [bank[2]],
    });
  });

  it("plays selected questions as a single round, ignoring the configured rounds", () => {
    const result = buildRounds({
      questions: bank,
      roundConfigs: rounds,
      selectedQuestionNumbers: [3, 1],
      bankName: "Trivia",
    });

    expect(result).toEqual({
      ok: true,
      rounds: [{ name: "Trivia", questions: [bank[2], bank[0]] }],
      spareQuestions: [bank[1], bank[3]],
    });
  });

  it("plays only the requested round", () => {
    const result = buildRounds({ questions: bank, roundConfigs: rounds, onlyRound: 2, bankName: "Trivia" });
    expect(result.ok && result.rounds.map((r) => r.name)).toEqual(["Hard"]);
  });

  it("explains a requested round that is missing or empty", () => {
    expect(buildRounds({ questions: bank, roundConfigs: rounds, onlyRound: 4, bankName: "T" })).toEqual({
      ok: false,
      error: "Round 4 does not exist; this bank has 3.",
    });
    expect(buildRounds({ questions: bank, roundConfigs: rounds, onlyRound: 3, bankName: "T" })).toEqual({
      ok: false,
      error: "Round 3 (Empty) has no questions.",
    });
  });

  it("explains when no configured round has questions", () => {
    expect(buildRounds({ questions: bank, roundConfigs: [{ name: "Gone", questionIds: ["x"] }], bankName: "T" })).toEqual({
      ok: false,
      error: "None of this bank's rounds have any questions.",
    });
  });

  it("plays only tagged questions as one round", () => {
    const tagged = [question("t1", { tags: ["Music"] }), question("t2"), question("t3", { tags: ["music", "80s"] })];
    const result = buildRounds({ questions: tagged, roundConfigs: rounds, tag: " MUSIC ", bankName: "T" });
    expect(result.ok && result.rounds[0]!.questions.map((q) => q.questionId)).toEqual(["t1", "t3"]);
  });

  it("explains a tag no question has", () => {
    expect(buildRounds({ questions: bank, roundConfigs: [], tag: "nope", bankName: "T" })).toEqual({
      ok: false,
      error: 'No questions in T are tagged "nope".',
    });
  });

  it("plays a random number of questions, at least one", () => {
    const pick = buildRounds({ questions: bank, roundConfigs: [], randomCount: 2, bankName: "T", random: sequence(0.5) });
    expect(pick.ok && pick.rounds[0]!.questions).toHaveLength(2);
    expect(pick.ok && pick.spareQuestions).toHaveLength(2);
    const one = buildRounds({ questions: bank, roundConfigs: [], randomCount: 0, bankName: "T" });
    expect(one.ok && one.rounds[0]!.questions).toHaveLength(1);
  });

  it("shuffles the questions in each round", () => {
    const result = buildRounds({ questions: bank, roundConfigs: [], shuffleQuestions: true, bankName: "T", random: sequence(0) });
    expect(result.ok && result.rounds[0]!.questions.map((q) => q.questionId)).toEqual(["q2", "q3", "q4", "q1"]);
  });
});

describe("prepareAnswers", () => {
  const choice = question("c", {
    answers: [
      { answerId: "1", answer: "One" },
      { answerId: "2", answer: "Two" },
      { answerId: "3", answer: "Three" },
    ],
  });
  const order = question("o", {
    type: "order",
    answers: [
      { answerId: "x", answer: "First" },
      { answerId: "y", answer: "Second" },
      { answerId: "z", answer: "Third" },
    ],
  });

  it("shuffles choice answers only when asked", () => {
    const kept = prepareAnswers([{ name: "R", questions: [choice] }], false, sequence(0));
    expect(kept.rounds[0]!.questions[0]).toBe(choice);

    const shuffled = prepareAnswers([{ name: "R", questions: [choice] }], true, sequence(0));
    expect(shuffled.rounds[0]!.questions[0]!.answers.map((a) => a.answerId)).toEqual(["2", "3", "1"]);
    expect(choice.answers.map((a) => a.answerId)).toEqual(["1", "2", "3"]);
  });

  it("shows an order question in a shuffled order that is never already right", () => {
    // A random value near 1 leaves the list as it is, so the first shuffle must be retried.
    const result = prepareAnswers([{ name: "R", questions: [order] }], false, sequence(0.99, 0.99, 0));
    const shown = result.displayOrders["o"]!;
    expect(shown.toSorted()).toEqual(["x", "y", "z"]);
    expect(shown).not.toEqual(["x", "y", "z"]);
    expect(result.rounds[0]!.questions[0]).toBe(order);
  });
});
