import { describe, expect, it } from "vitest";
import {
  editDistance,
  judgeQuestion,
  matchesTypedAnswer,
  normalizeAnswer,
  parseNumberGuess,
  parseOrderGuess,
  scoreQuestion,
} from "../../src/handlers/scoring.ts";
import type { Question } from "../../src/question.interfaces.ts";
import type { ScoringRules } from "../../src/quizConfig.interfaces.ts";

const choice: Question = {
  questionId: "q",
  question: "?",
  answers: [
    { answerId: "a", answer: "A" },
    { answerId: "b", answer: "B" },
  ],
  correctAnswerId: "a",
  questionShowTimeMs: 10000,
};

const noRules: ScoringRules = { speedBonus: false, streakBonus: false, confidence: false, tieBreaker: false };

describe("typed answers", () => {
  it("ignores case, accents, punctuation and a leading article", () => {
    expect(normalizeAnswer("  The Café-Noir!! ")).toBe("cafe noir");
    expect(normalizeAnswer("An Apple")).toBe("apple");
  });

  it("counts edits", () => {
    expect(editDistance("kitten", "sitting")).toBe(3);
    expect(editDistance("", "abc")).toBe(3);
    expect(editDistance("same", "same")).toBe(0);
    expect(editDistance("abc", "")).toBe(3);
    expect(editDistance("flaw", "lawn")).toBe(2);
  });

  it("allows one typo per five letters", () => {
    expect(matchesTypedAnswer("Shakespear", ["William Shakespeare", "Shakespeare"])).toBe(true);
    expect(matchesTypedAnswer("Paris", ["paris"])).toBe(true);
    expect(matchesTypedAnswer("Pariz", ["Rome"])).toBe(false);
    expect(matchesTypedAnswer("Cat", ["Car"])).toBe(false);
    expect(matchesTypedAnswer("   ", ["anything"])).toBe(false);
  });
});

describe("number and order guesses", () => {
  it("reads numbers with thousands separators", () => {
    expect(parseNumberGuess("1,969")).toBe(1969);
    expect(parseNumberGuess(" 3.5 ")).toBe(3.5);
    expect(parseNumberGuess("lots")).toBeUndefined();
    expect(parseNumberGuess("")).toBeUndefined();
  });

  it("reads letters in order, ignoring separators", () => {
    expect(parseOrderGuess("b, c a", ["x", "y", "z"])).toEqual(["y", "z", "x"]);
    expect(parseOrderGuess("Q", ["x"])).toEqual([""]);
  });

  it("treats a missing guess as no guess", () => {
    expect(parseNumberGuess(undefined)).toBeUndefined();
    expect(parseOrderGuess(undefined, ["x"])).toEqual([]);
  });

  it("judges a typed answer with no text as wrong, and a number question with no answer against zero", () => {
    const typed: Question = { ...choice, type: "typed", acceptedAnswers: ["Paris"] };
    expect(judgeQuestion(typed, [{ userId: "u", elapsedMs: 0 }])).toEqual([]);

    const number: Question = { ...choice, type: "number" };
    expect(
      judgeQuestion(number, [
        { userId: "zero", text: "0", elapsedMs: 0 },
        { userId: "far", text: "9", elapsedMs: 0 },
      ]),
    ).toEqual(["zero"]);
  });
});

describe("judgeQuestion", () => {
  it("marks choice answers by ID", () => {
    expect(judgeQuestion(choice, [{ userId: "u1", answerId: "a", elapsedMs: 0 }, { userId: "u2", answerId: "b", elapsedMs: 0 }])).toEqual(["u1"]);
  });

  it("marks typed answers against the accepted spellings, or the answers when none are set", () => {
    const typed: Question = { ...choice, type: "typed", answers: [{ answerId: "a", answer: "Everest" }] };
    expect(judgeQuestion(typed, [{ userId: "u", text: "everest", elapsedMs: 0 }])).toEqual(["u"]);
    expect(judgeQuestion({ ...typed, acceptedAnswers: ["Chomolungma"] }, [{ userId: "u", text: "everest", elapsedMs: 0 }])).toEqual([]);
  });

  it("gives a number question to everyone within the tolerance", () => {
    const number: Question = { ...choice, type: "number", numericAnswer: 100, tolerance: 5 };
    const answers = [
      { userId: "near", text: "96", elapsedMs: 0 },
      { userId: "exact", text: "100", elapsedMs: 0 },
      { userId: "far", text: "200", elapsedMs: 0 },
    ];
    expect(judgeQuestion(number, answers)).toEqual(["near", "exact"]);
  });

  it("gives a number question to the closest guesses when nobody is within the tolerance", () => {
    const number: Question = { ...choice, type: "number", numericAnswer: 1969 };
    const answers = [
      { userId: "a", text: "1960", elapsedMs: 0 },
      { userId: "b", text: "1978", elapsedMs: 0 },
      { userId: "c", text: "1975", elapsedMs: 0 },
      { userId: "junk", text: "soon", elapsedMs: 0 },
    ];
    // 1975 is 6 away, closer than 1960 (9) and 1978 (9).
    expect(judgeQuestion(number, answers)).toEqual(["c"]);
  });

  it("marks an order question by the sequence, read through the shown letters", () => {
    const order: Question = {
      ...choice,
      type: "order",
      answers: [
        { answerId: "x", answer: "1st" },
        { answerId: "y", answer: "2nd" },
        { answerId: "z", answer: "3rd" },
      ],
    };
    const shown = ["z", "x", "y"];
    expect(judgeQuestion(order, [{ userId: "right", text: "BCA", elapsedMs: 0 }, { userId: "wrong", text: "ABC", elapsedMs: 0 }], shown)).toEqual(["right"]);
  });
});

describe("scoreQuestion", () => {
  const score = (rules: Partial<ScoringRules>, answers: Parameters<typeof scoreQuestion>[0]["answers"], extra = {}) =>
    scoreQuestion({ question: choice, answers, timeLimitMs: 10000, rules: { ...noRules, ...rules }, multiplier: 1, streaks: {}, ...extra });

  it("gives 100 points for a right answer and none for a wrong one", () => {
    const result = score({}, [
      { userId: "u1", answerId: "a", elapsedMs: 9000 },
      { userId: "u2", answerId: "b", elapsedMs: 1000 },
    ]);
    expect(result.points).toEqual({ u1: 100, u2: 0 });
    expect(result.correctUserIds).toEqual(["u1"]);
  });

  it("applies the question's points and the round's multiplier", () => {
    const result = scoreQuestion({
      question: { ...choice, points: 3 },
      answers: [{ userId: "u", answerId: "a", elapsedMs: 0 }],
      timeLimitMs: 10000,
      rules: noRules,
      multiplier: 2,
      streaks: {},
    });
    expect(result.points).toEqual({ u: 600 });
  });

  it("scales from full points to half by speed", () => {
    const result = score({ speedBonus: true }, [
      { userId: "instant", answerId: "a", elapsedMs: 0 },
      { userId: "half", answerId: "a", elapsedMs: 5000 },
      { userId: "buzzer", answerId: "a", elapsedMs: 10000 },
      { userId: "late", answerId: "a", elapsedMs: 15000 },
    ]);
    expect(result.points).toEqual({ instant: 100, half: 75, buzzer: 50, late: 50 });
  });

  it("halves the points for a hint", () => {
    expect(score({}, [{ userId: "u", answerId: "a", hintUsed: true, elapsedMs: 0 }]).points).toEqual({ u: 50 });
  });

  it("adds half for a winning wager and takes half for a losing one, only when wagers are on", () => {
    const answers = [
      { userId: "win", answerId: "a", boosted: true, elapsedMs: 0 },
      { userId: "lose", answerId: "b", boosted: true, elapsedMs: 0 },
    ];
    expect(score({ confidence: true }, answers).points).toEqual({ win: 150, lose: -50 });
    expect(score({}, answers).points).toEqual({ win: 100, lose: 0 });
  });

  it("builds streaks, adds a capped bonus, and resets on a miss or no answer", () => {
    const result = score(
      { streakBonus: true },
      [
        { userId: "second", answerId: "a", elapsedMs: 0 },
        { userId: "long", answerId: "a", elapsedMs: 0 },
        { userId: "wrong", answerId: "b", elapsedMs: 0 },
      ],
      { streaks: { second: 1, long: 9, wrong: 4, absent: 3 } },
    );
    expect(result.points).toEqual({ second: 110, long: 150, wrong: 0 });
    expect(result.streaks).toEqual({ second: 2, long: 10, wrong: 0, absent: 0 });
  });
});
