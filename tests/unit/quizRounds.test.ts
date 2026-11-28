import { describe, expect, it } from "vitest";
import { buildRounds, parseQuestionSelection } from "../../src/handlers/quizRounds.js";
import type { Question } from "../../src/question.interfaces.js";

const question = (id: string): Question => ({
  questionId: id,
  question: `${id}?`,
  answers: [{ answerId: `${id}-a`, answer: "A" }],
  correctAnswerId: `${id}-a`,
  questionShowTimeMs: 10000,
});

const bank = [question("q1"), question("q2"), question("q3"), question("q4")];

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

describe("buildRounds", () => {
  const rounds = [
    { name: "Easy", questionIds: ["q1", "q2"], questionTimeMs: 20000 },
    { name: "Hard", questionIds: ["q4", "missing"] },
    { name: "Empty", questionIds: [] },
  ];

  it("plays the whole bank as one round named after it when no rounds are set up", () => {
    expect(buildRounds({ questions: bank, roundConfigs: [], bankName: "Trivia" })).toEqual({
      ok: true,
      rounds: [{ name: "Trivia", questions: bank }],
    });
  });

  it("builds the configured rounds, dropping missing questions and empty rounds", () => {
    const result = buildRounds({ questions: bank, roundConfigs: rounds, bankName: "Trivia" });

    expect(result).toEqual({
      ok: true,
      rounds: [
        { name: "Easy", questionTimeMs: 20000, questions: [bank[0], bank[1]] },
        { name: "Hard", questionTimeMs: undefined, questions: [bank[3]] },
      ],
    });
  });

  it("plays selected questions as a single round, ignoring the configured rounds", () => {
    const result = buildRounds({
      questions: bank,
      roundConfigs: rounds,
      selectedQuestionNumbers: [3, 1],
      bankName: "Trivia",
    });

    expect(result).toEqual({ ok: true, rounds: [{ name: "Trivia", questions: [bank[2], bank[0]] }] });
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
    expect(
      buildRounds({ questions: bank, roundConfigs: [{ name: "Gone", questionIds: ["x"] }], bankName: "T" }),
    ).toEqual({ ok: false, error: "None of this bank's rounds have any questions." });
  });
});
