import { describe, expect, it } from "vitest";
import { applyCorrection, CorrectionKind, isPlayerCorrection } from "../../src/handlers/playerCorrection.ts";
import { recordAnswer, startQuestion } from "../../src/handlers/quizProgress.ts";
import type { Question } from "../../src/question.interfaces.ts";
import { makeQuizState } from "../helpers/quizStateFactory.ts";

const question: Question = {
  questionId: "q1",
  question: "Pick",
  answers: [
    { answerId: "a", answer: "Right" },
    { answerId: "b", answer: "Wrong" },
  ],
  correctAnswerId: "a",
  questionShowTimeMs: 10000,
};

describe("isPlayerCorrection", () => {
  it("accepts a player, a known kind and a number of points", () => {
    expect(isPlayerCorrection({ userId: "u", kind: "add", points: 5 })).toBe(true);
    expect(isPlayerCorrection({ userId: "u", kind: "revive", points: 0 })).toBe(true);
  });

  it("rejects anything else", () => {
    expect(isPlayerCorrection(null)).toBe(false);
    expect(isPlayerCorrection("add")).toBe(false);
    expect(isPlayerCorrection({ kind: "add", points: 5 })).toBe(false);
    expect(isPlayerCorrection({ userId: "u", kind: "explode", points: 5 })).toBe(false);
    expect(isPlayerCorrection({ userId: "u", kind: "add", points: Number.NaN })).toBe(false);
    expect(isPlayerCorrection({ userId: "u", kind: "add" })).toBe(false);
  });
});

describe("applyCorrection", () => {
  it("adds or takes points from the game total, for players with or without a score", () => {
    const quiz = makeQuizState({ totalScores: { u: 100 } });
    applyCorrection(quiz, { userId: "u", kind: CorrectionKind.Add, points: -40 });
    applyCorrection(quiz, { userId: "new", kind: CorrectionKind.Add, points: 25 });
    expect(quiz.totalScores).toEqual({ u: 60, new: 25 });
  });

  it("sets the shown game total, allowing for the round so far", () => {
    const quiz = makeQuizState({ totalScores: { u: 100 }, roundScores: { u: 30 } });
    applyCorrection(quiz, { userId: "u", kind: CorrectionKind.Set, points: 500 });
    applyCorrection(quiz, { userId: "fresh", kind: CorrectionKind.Set, points: 10 });
    expect(quiz.totalScores).toEqual({ u: 470, fresh: 10 });
  });

  it("brings a player back with one life in a knockout game, and back in a classic one", () => {
    const threeLives = makeQuizState({ format: "threeLives", eliminated: ["u", "v"], livesLost: { u: 3 } });
    applyCorrection(threeLives, { userId: "u", kind: CorrectionKind.Revive, points: 0 });
    expect(threeLives.eliminated).toEqual(["v"]);
    expect(threeLives.livesLost).toEqual({ u: 2 });

    // A game from before lives were counted gets a count.
    const older = makeQuizState({ format: "lastStanding", eliminated: ["u"] });
    delete older.livesLost;
    applyCorrection(older, { userId: "u", kind: CorrectionKind.Revive, points: 0 });
    expect(older.livesLost).toEqual({ u: 0 });

    const classic = makeQuizState({ eliminated: ["u"] });
    applyCorrection(classic, { userId: "u", kind: CorrectionKind.Revive, points: 0 });
    expect(classic.eliminated).toEqual([]);
    expect(classic.livesLost).toEqual({});
  });

  it("removes a player: their scores, their open answer, and any later answers", () => {
    const quiz = makeQuizState({
      rounds: [{ name: "R", questions: [question] }],
      players: ["u", "v"],
      totalScores: { u: 100, v: 50 },
    });
    startQuestion(quiz, question);
    quiz.roundScores = { u: 10, v: 5 };
    recordAnswer(quiz, { userId: "u", selectedAnswerId: "a" }, 0);
    recordAnswer(quiz, { userId: "v", selectedAnswerId: "a" }, 0);

    applyCorrection(quiz, { userId: "u", kind: CorrectionKind.Remove, points: 0 });

    expect(quiz.totalScores).toEqual({ v: 50 });
    expect(quiz.roundScores).toEqual({ v: 5 });
    expect(quiz.players).toEqual(["v"]);
    expect(quiz.answers.map((a) => a.userId)).toEqual(["v"]);
    expect(quiz.answeredUsersForQuestion).toEqual(["v"]);
    expect(quiz.eliminated).toEqual(["u"]);
    expect(recordAnswer(quiz, { userId: "u", selectedAnswerId: "a" }, 0)).toBe("ignored");

    // Removing twice does not list them twice.
    applyCorrection(quiz, { userId: "u", kind: CorrectionKind.Remove, points: 0 });
    expect(quiz.eliminated).toEqual(["u"]);
  });
});
