import { describe, expect, it } from "vitest";
import {
  aliveCount,
  finishQuestion,
  finishRound,
  finalStandings,
  isKnockoutDecided,
  keepFastestCorrect,
  liveStatus,
  recordAnswer,
  startQuestion,
  tiedLeaders,
} from "../../src/handlers/quizProgress.ts";
import type { Question } from "../../src/question.interfaces.ts";
import { makeQuizState } from "../helpers/quizStateFactory.ts";

const question: Question = {
  questionId: "q1",
  question: "Pick one",
  answers: [
    { answerId: "a", answer: "Right" },
    { answerId: "b", answer: "Wrong" },
    { answerId: "c", answer: "Also wrong" },
    { answerId: "d", answer: "Nope" },
  ],
  correctAnswerId: "a",
  questionShowTimeMs: 10000,
  hint: "Not B",
};

const typed: Question = { ...question, questionId: "q2", type: "typed", acceptedAnswers: ["Right"] };

const started = (overrides = {}) => {
  const quiz = makeQuizState({ rounds: [{ name: "R", questions: [question, typed, { ...question, questionId: "q3" }] }], ...overrides });
  startQuestion(quiz, question);
  return quiz;
};

describe("recordAnswer", () => {
  it("records the first answer from each player, with their team", () => {
    const quiz = started({ teamRoleIds: ["red", "blue"] });

    expect(recordAnswer(quiz, { userId: "u1", selectedAnswerId: "a", roles: ["x", "blue"], token: "t" }, 1200)).toBe("answer");
    expect(recordAnswer(quiz, { userId: "u1", selectedAnswerId: "b" }, 1500)).toBe("ignored");

    expect(quiz.answers).toEqual([
      {
        userId: "u1",
        answerId: "a",
        text: undefined,
        boosted: false,
        hintUsed: false,
        elapsedMs: 1200,
        teamId: "blue",
        token: "t",
        applicationId: undefined,
      },
    ]);
    expect(quiz.teams).toEqual({ u1: "blue" });
    expect(quiz.players).toEqual(["u1"]);
  });

  it("ignores answers for another question, unknown answers, and blank text", () => {
    const quiz = started();
    expect(recordAnswer(quiz, { userId: "u", questionId: "other", selectedAnswerId: "a" }, 0)).toBe("ignored");
    expect(recordAnswer(quiz, { userId: "u", selectedAnswerId: "zzz" }, 0)).toBe("ignored");
    startQuestion(quiz, typed);
    expect(recordAnswer(quiz, { userId: "u", text: "  " }, 0)).toBe("ignored");
    expect(recordAnswer(quiz, { userId: "u", text: "right" }, 0)).toBe("answer");
  });

  it("only counts a wager when wagers are on", () => {
    const off = started();
    recordAnswer(off, { userId: "u", selectedAnswerId: "a", boosted: true }, 0);
    expect(off.answers[0]!.boosted).toBe(false);

    const on = started({ rules: { speedBonus: false, streakBonus: false, confidence: true, tieBreaker: false } });
    recordAnswer(on, { userId: "u", selectedAnswerId: "a", boosted: true }, 0);
    expect(on.answers[0]!.boosted).toBe(true);
  });

  it("remembers a hint and marks the later answer", () => {
    const quiz = started();
    expect(recordAnswer(quiz, { userId: "u", kind: "hint" }, 0)).toBe("hint");
    recordAnswer(quiz, { userId: "u", selectedAnswerId: "a" }, 0);
    expect(quiz.answers[0]!.hintUsed).toBe(true);
  });

  it("ignores knocked-out players and players outside a tie-breaker", () => {
    const quiz = started({ eliminated: ["out"], onlyUserIds: ["in", "out"] });
    expect(recordAnswer(quiz, { userId: "out", selectedAnswerId: "a" }, 0)).toBe("ignored");
    expect(recordAnswer(quiz, { userId: "watcher", selectedAnswerId: "a" }, 0)).toBe("ignored");
    expect(recordAnswer(quiz, { userId: "in", selectedAnswerId: "a" }, 0)).toBe("answer");
  });

  it("clamps a negative elapsed time", () => {
    const quiz = started();
    recordAnswer(quiz, { userId: "u", selectedAnswerId: "a" }, -5);
    expect(quiz.answers[0]!.elapsedMs).toBe(0);
  });
});

describe("finishQuestion", () => {
  it("scores the round and keeps each player's stats", () => {
    const quiz = started({ rules: { speedBonus: false, streakBonus: true, confidence: false, tieBreaker: false } });
    recordAnswer(quiz, { userId: "u1", selectedAnswerId: "a" }, 1500);
    recordAnswer(quiz, { userId: "u2", selectedAnswerId: "b" }, 900);

    finishQuestion(quiz, question, 10000, 1);

    expect(quiz.roundScores).toEqual({ u1: 100, u2: 0 });
    expect(quiz.lastPoints).toEqual({ u1: 100, u2: 0 });
    expect(quiz.correctUsersForQuestion).toEqual(["u1"]);
    expect(quiz.streaks).toEqual({ u1: 1, u2: 0 });
    expect(quiz.bestStreaks).toEqual({ u1: 1, u2: 0 });
    expect(quiz.answeredCounts).toEqual({ u1: 1, u2: 1 });
    expect(quiz.correctCounts).toEqual({ u1: 1 });
    expect(quiz.fastestCorrectMs).toEqual({ u1: 1500 });
    expect(quiz.questionStats).toEqual([{ questionId: "q1", question: "Pick one", roundIndex: 0, answered: 2, correct: 1 }]);
  });

  it("knocks out wrong and silent players in last one standing", () => {
    const quiz = started({ format: "lastStanding", players: ["u1", "u2", "u3"] });
    recordAnswer(quiz, { userId: "u1", selectedAnswerId: "a" }, 0);
    recordAnswer(quiz, { userId: "u2", selectedAnswerId: "b" }, 0);

    finishQuestion(quiz, question, 10000, 1);

    expect(quiz.eliminated).toEqual(["u2", "u3"]);
    expect(quiz.lastEliminated).toEqual(["u2", "u3"]);
    expect(aliveCount(quiz)).toBe(1);
    expect(isKnockoutDecided(quiz)).toBe(true);
  });

  it("knocks nobody out when everyone gets it wrong", () => {
    const quiz = started({ format: "lastStanding" });
    recordAnswer(quiz, { userId: "u1", selectedAnswerId: "b" }, 0);
    recordAnswer(quiz, { userId: "u2", selectedAnswerId: "c" }, 0);

    finishQuestion(quiz, question, 10000, 1);

    expect(quiz.eliminated).toEqual([]);
    expect(isKnockoutDecided(quiz)).toBe(false);
  });

  it("never decides a classic game early", () => {
    expect(isKnockoutDecided(started({ players: ["u1", "u2"], eliminated: ["u2"] }))).toBe(false);
  });

  it("takes a life for each miss in three lives, and knocks out on the third", () => {
    const quiz = started({ format: "threeLives", players: ["u1", "u2", "u3"], livesLost: { u3: 2 } });
    recordAnswer(quiz, { userId: "u1", selectedAnswerId: "a" }, 0);
    recordAnswer(quiz, { userId: "u2", selectedAnswerId: "b" }, 0);

    finishQuestion(quiz, question, 10000, 1);

    expect(quiz.livesLost).toEqual({ u2: 1, u3: 3 });
    expect(quiz.lastLostLife).toEqual(["u2"]);
    expect(quiz.lastEliminated).toEqual(["u3"]);
    expect(quiz.eliminated).toEqual(["u3"]);
    expect(isKnockoutDecided(quiz)).toBe(false);
  });

  it("keeps a last-one-standing game going that started before lives were counted", () => {
    const quiz = started({ format: "lastStanding", players: ["u1", "u2"] });
    // The saved state of a game already running when this version was deployed has no lives count.
    delete quiz.livesLost;
    recordAnswer(quiz, { userId: "u1", selectedAnswerId: "a" }, 0);
    recordAnswer(quiz, { userId: "u2", selectedAnswerId: "b" }, 0);

    finishQuestion(quiz, question, 10000, 1);

    expect(quiz.livesLost).toEqual({ u2: 1 });
    expect(quiz.eliminated).toEqual(["u2"]);
    expect(isKnockoutDecided(quiz)).toBe(true);
  });

  it("takes no lives when everyone misses in three lives", () => {
    const quiz = started({ format: "threeLives", players: ["u1", "u2"] });
    recordAnswer(quiz, { userId: "u1", selectedAnswerId: "b" }, 0);

    finishQuestion(quiz, question, 10000, 1);

    expect(quiz.livesLost).toEqual({});
    expect(quiz.eliminated).toEqual([]);
  });

  it("gives the points only to the quickest right answer in fastest finger", () => {
    const quiz = started({ format: "fastestFinger" });
    recordAnswer(quiz, { userId: "slow", selectedAnswerId: "a" }, 4000);
    recordAnswer(quiz, { userId: "fast", selectedAnswerId: "a" }, 1000);
    recordAnswer(quiz, { userId: "wrong", selectedAnswerId: "b" }, 500);

    finishQuestion(quiz, question, 10000, 1);

    expect(quiz.lastPoints).toEqual({ slow: 0, fast: 100, wrong: 0 });
    expect(quiz.roundScores).toEqual({ slow: 0, fast: 100, wrong: 0 });
    // Both still count as right for their stats.
    expect(quiz.correctUsersForQuestion).toEqual(["slow", "fast"]);
  });
});

describe("keepFastestCorrect", () => {
  it("lets the first of equally quick answers win and keeps a lost wager", () => {
    const answers = [
      { userId: "first", elapsedMs: 800 },
      { userId: "second", elapsedMs: 800 },
      { userId: "gambler", elapsedMs: 100 },
    ];
    expect(keepFastestCorrect(answers, { first: 100, second: 100, gambler: -50 }, ["first", "second"])).toEqual({
      first: 100,
      second: 0,
      gambler: -50,
    });
  });

  it("changes nothing when nobody is right", () => {
    expect(keepFastestCorrect([{ userId: "u", elapsedMs: 1 }], { u: 0 }, [])).toEqual({ u: 0 });
  });
});

describe("finishRound", () => {
  it("adds the round to the totals and counts perfect rounds of three or more", () => {
    const quiz = started({ roundScores: { u1: 300, u2: 100 }, totalScores: { u1: 50 }, roundCorrect: { u1: 3, u2: 1 } });

    finishRound(quiz, 3);

    expect(quiz.totalScores).toEqual({ u1: 350, u2: 100 });
    expect(quiz.perfectRounds).toEqual({ u1: 1 });
    expect(quiz.roundCorrect).toEqual({});
    expect(quiz.currentQuestionId).toBeUndefined();
  });

  it("does not count a short round as perfect", () => {
    const quiz = started({ roundCorrect: { u1: 2 } });
    finishRound(quiz, 2);
    expect(quiz.perfectRounds).toEqual({});
  });
});

describe("tiedLeaders", () => {
  it("lists players tied for first with points", () => {
    expect(tiedLeaders(makeQuizState({ totalScores: { a: 5, b: 5, c: 2 } }))).toEqual(["a", "b"]);
    expect(tiedLeaders(makeQuizState({ totalScores: { a: 5, b: 4 } }))).toEqual([]);
    expect(tiedLeaders(makeQuizState({ totalScores: { a: 0, b: 0 } }))).toEqual([]);
  });
});

describe("liveStatus", () => {
  it("describes the open question with lettered answers, the hint and a 50:50", () => {
    const quiz = started({ questionEndsAt: 123, totalScores: { u1: 100 }, roundScores: { u2: 300 } });
    recordAnswer(quiz, { userId: "u1", selectedAnswerId: "a" }, 0);

    expect(liveStatus(quiz, "question")).toEqual({
      phase: "question",
      bankName: "bank1",
      channelId: "channel123",
      roundIndex: 0,
      roundCount: 1,
      roundName: "R",
      questionNumber: 1,
      questionCount: 3,
      questionId: "q1",
      question: "Pick one",
      type: "choice",
      answers: [
        { answerId: "a", letter: "A", text: "Right" },
        { answerId: "b", letter: "B", text: "Wrong" },
        { answerId: "c", letter: "C", text: "Also wrong" },
        { answerId: "d", letter: "D", text: "Nope" },
      ],
      hint: "Not B",
      fiftyFiftyAnswerIds: ["b", "c"],
      endsAt: 123,
      answered: 1,
      players: 1,
      stillIn: 1,
      leaders: [
        { userId: "u2", score: 300 },
        { userId: "u1", score: 100 },
      ],
    });
  });

  it("leaves the question out between questions and uses only totals when finished", () => {
    const quiz = started({ totalScores: { u1: 100 }, roundScores: { u1: 50 } });
    const between = liveStatus(quiz, "between");
    expect(between.questionId).toBeUndefined();
    expect(between.answers).toEqual([]);
    expect(between.leaders).toEqual([{ userId: "u1", score: 150 }]);
    expect(liveStatus(quiz, "finished").leaders).toEqual([{ userId: "u1", score: 100 }]);
  });

  it("describes a quiz past its last round with an empty round", () => {
    const status = liveStatus(makeQuizState({ rounds: [], roundIndex: 0 }), "between");
    expect(status).toMatchObject({ roundName: "", questionCount: 0, roundCount: 0 });
  });
});

describe("edge cases", () => {
  it("ignores answers when no question is open", () => {
    const quiz = makeQuizState({ rounds: [{ name: "R", questions: [question] }] });
    expect(recordAnswer(quiz, { userId: "u", selectedAnswerId: "a" }, 0)).toBe("ignored");
  });

  it("records a second hint request once, and ignores a typed answer with no text", () => {
    const quiz = started();
    recordAnswer(quiz, { userId: "u", kind: "hint" }, 0);
    recordAnswer(quiz, { userId: "u", kind: "hint" }, 0);
    expect(quiz.hintsUsed).toEqual(["u"]);

    startQuestion(quiz, typed);
    expect(recordAnswer(quiz, { userId: "u" }, 0)).toBe("ignored");
  });

  it("charges for a hint whose request arrived after the player's answer", () => {
    const quiz = started();
    recordAnswer(quiz, { userId: "u", selectedAnswerId: "a" }, 0);
    expect(recordAnswer(quiz, { userId: "u", kind: "hint" }, 0)).toBe("hint");
    expect(quiz.answers[0]!.hintUsed).toBe(true);
  });

  it("offers a 50:50 only for a choice question with four or more answers", () => {
    const three: Question = { ...question, questionId: "three", answers: question.answers.slice(0, 3) };
    const quiz = makeQuizState({ rounds: [{ name: "R", questions: [three, typed, question] }] });
    startQuestion(quiz, three);
    expect(liveStatus(quiz, "question").fiftyFiftyAnswerIds).toBeUndefined();
    startQuestion(quiz, typed);
    expect(liveStatus(quiz, "question").fiftyFiftyAnswerIds).toBeUndefined();
    startQuestion(quiz, question);
    expect(liveStatus(quiz, "question").fiftyFiftyAnswerIds).toEqual(["b", "c"]);
  });

  it("ranks the players still in ahead of everyone knocked out", () => {
    const quiz = makeQuizState({ format: "lastStanding", totalScores: { out: 500, a: 100, b: 200 }, eliminated: ["out"] });
    expect(finalStandings(quiz)).toEqual([
      { userId: "b", score: 200, rank: 1 },
      { userId: "a", score: 100, rank: 2 },
      { userId: "out", score: 500, rank: 3 },
    ]);
    // With everyone knocked out, or nobody, the points decide.
    expect(finalStandings(makeQuizState({ format: "threeLives", totalScores: { x: 1 }, eliminated: ["x"] }))[0]!.rank).toBe(1);
    expect(finalStandings(makeQuizState({ format: "threeLives", totalScores: { x: 1 } }))[0]!.rank).toBe(1);
    // A knocked-out player cannot be tied for first, since they could not answer a tie-breaker.
    expect(tiedLeaders(makeQuizState({ format: "lastStanding", totalScores: { a: 5, out: 5 }, eliminated: ["out"] }))).toEqual([]);
  });

  it("keeps a player's fastest right answer across questions", () => {
    const quiz = started({ fastestCorrectMs: { u1: 500 } });
    recordAnswer(quiz, { userId: "u1", selectedAnswerId: "a" }, 900);
    finishQuestion(quiz, question, 10000, 1);
    expect(quiz.fastestCorrectMs).toEqual({ u1: 500 });
  });

  it("takes a life without knocking anyone out while lives are left", () => {
    const quiz = started({ format: "threeLives", players: ["u1", "u2"] });
    recordAnswer(quiz, { userId: "u1", selectedAnswerId: "a" }, 0);
    finishQuestion(quiz, question, 10000, 1);
    expect(quiz.lastLostLife).toEqual(["u2"]);
    expect(quiz.lastEliminated).toEqual([]);
  });
});
