import { describe, expect, it } from "vitest";
import { ButtonStyle, ComponentType, MessageFlags } from "discord-api-types/v10";
import {
  buildFinalResultsMessage,
  buildQuestionButtons,
  buildQuestionMessage,
  buildRevealText,
  buildRoundResultsMessage,
  buildRoundStartMessage,
  buildSummaryMessage,
  buildTieBreakMessage,
  correctAnswerText,
  fitLines,
  formatLeaderboard,
  limitText,
  MaxContent,
  MaxEmbedDescription,
  playerAnswerText,
  teamScores,
} from "../../src/handlers/quizMessages.ts";
import type { QuizRound } from "../../src/handlers/quizState.interfaces.ts";
import type { Question } from "../../src/question.interfaces.ts";
import { makeQuizState } from "../helpers/quizStateFactory.ts";

/** Joins every text display in a Components V2 message. */
function textOf(body: ReturnType<typeof buildFinalResultsMessage>): string {
  const container = body.components![0] as { type: number; components: { type: number; content?: string }[] };
  expect(container.type).toBe(ComponentType.Container);
  return container.components
    .filter((c) => c.type === ComponentType.TextDisplay)
    .map((c) => c.content)
    .join("\n");
}

const round: QuizRound = { name: "Science", questions: [] };

const choice: Question = {
  questionId: "q1",
  question: "Capital of France?",
  answers: [
    { answerId: "a1", answer: "London" },
    { answerId: "a2", answer: "Paris" },
    { answerId: "a3", answer: "Rome" },
    { answerId: "a4", answer: "Madrid" },
  ],
  correctAnswerId: "a2",
  questionShowTimeMs: 20000,
};

const resultsQuiz = (overrides = {}) =>
  makeQuizState({ rounds: [round], roundScores: { a: 2 }, totalScores: { a: 5, b: 4 }, ...overrides });

describe("quizMessages", () => {
  it("sends results as Components V2 messages", () => {
    const body = buildRoundResultsMessage(resultsQuiz());
    expect(body.flags).toBe(MessageFlags.IsComponentsV2);
    expect(body.content).toBeUndefined();
    expect(body.embeds).toBeUndefined();
  });

  it("formats a leaderboard with ranks and points", () => {
    expect(formatLeaderboard("en", { b: 1, a: 3 })).toBe("**1.** <@a> — 3 points\n**2.** <@b> — 1 point");
  });

  it("says when nobody answered, in the quiz's language", () => {
    expect(formatLeaderboard("en", {})).toBe("Nobody answered this time.");
    expect(formatLeaderboard("fr", {})).toBe("Personne n'a répondu cette fois.");
  });

  it("cuts a long leaderboard off at 25 players", () => {
    const scores = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`u${i}`, 30 - i]));
    const text = formatLeaderboard("en", scores);
    expect(text.split("\n")).toHaveLength(26);
    expect(text.endsWith("…and 5 more")).toBe(true);
  });

  it("announces a round with its question count, time and multiplier", () => {
    const text = textOf(
      buildRoundStartMessage("en", { ...round, pointsMultiplier: 2, questions: [{} as never, {} as never] }, 2, 3, 15000),
    );
    expect(text).toContain("Round 2 of 3: Science");
    expect(text).toContain("2 questions, 15 seconds each");
    expect(text).toContain("Points ×2 this round!");
  });

  it("prefers the round's own question time and handles a single question", () => {
    const text = textOf(buildRoundStartMessage("en", { ...round, questionTimeMs: 30000, questions: [{} as never] }, 1, 1, 5000));
    expect(text).toContain("1 question, 30 seconds each");
    expect(text).not.toContain("×");
  });

  it("shows the round scores and the game totals", () => {
    const text = textOf(buildRoundResultsMessage(resultsQuiz()));
    expect(text).toContain("Round 1 results: Science");
    expect(text).toContain("**1.** <@a> — 2 points");
    expect(text).toContain("### Game totals");
    expect(text).toContain("**2.** <@b> — 4 points");
    expect(text).not.toContain("Team standings");
  });

  it("averages each team's members and shows team standings", () => {
    const quiz = resultsQuiz({ teams: { a: "red", b: "blue", c: "red" }, totalScores: { a: 6, b: 5, c: 2 } });
    expect(teamScores(quiz, quiz.totalScores)).toEqual({ red: 4, blue: 5 });
    const text = textOf(buildRoundResultsMessage(quiz));
    expect(text).toContain("### Team standings\n**1.** <@&blue> — 5 points\n**2.** <@&red> — 4 points");
  });

  it("congratulates the winner, shows the top three with medals, and only pings them", () => {
    const body = buildFinalResultsMessage(makeQuizState({ totalScores: { a: 9, b: 7, c: 5, d: 2 } }));
    const text = textOf(body);

    expect(text).toContain("🎉 Congratulations!");
    expect(text).toContain("<@a> wins the quiz!");
    expect(text).toContain("🥇 <@a> — 9 points\n🥈 <@b> — 7 points\n🥉 <@c> — 5 points");
    expect(text).toContain("**4.** <@d> — 2 points");
    expect(body.allowed_mentions).toEqual({ users: ["a", "b", "c"] });
  });

  it("names everyone tied for first", () => {
    const text = textOf(buildFinalResultsMessage(makeQuizState({ totalScores: { a: 3, b: 3 } })));
    expect(text).toContain("<@a> and <@b> share first place!");
    expect(text).toContain("🥇 <@a> — 3 points\n🥇 <@b> — 3 points");
  });

  it("thanks players when nobody scored", () => {
    const body = buildFinalResultsMessage(makeQuizState({ totalScores: { a: 0 } }));
    expect(textOf(body)).toContain("Nobody scored this time.");
    expect(body.allowed_mentions).toEqual({ users: [] });
  });

  it("announces a tie-breaker and pings the tied players", () => {
    const body = buildTieBreakMessage(makeQuizState({ onlyUserIds: ["a", "b"], locale: "de" }));
    expect(textOf(body)).toContain("<@a> und <@b> liegen gleichauf vorn.");
    expect(body.allowed_mentions).toEqual({ users: ["a", "b"] });
  });

  describe("question message", () => {
    it("shows the answers on the buttons with a live countdown and answer count", () => {
      const quiz = makeQuizState({ rounds: [{ name: "R", questions: [choice] }], questionEndsAt: 1_700_000_000_500 });
      const body = buildQuestionMessage(quiz, choice, 1, "open", "https://img");
      const embed = body.embeds![0]!;

      expect(embed.title).toBe("Quiz Question 1");
      expect(embed.description).toContain("**B** · Paris");
      expect(embed.description).toContain("⏱️ Ends <t:1700000001:R> · 0 answered");
      expect(embed.image).toEqual({ url: "https://img" });

      const buttons = body.components![0]!.components;
      expect(buttons.map((b) => b.label)).toEqual(["A · London", "B · Paris", "C · Rome", "D · Madrid"]);
      expect(buttons[0]!.custom_id).toBe("answer_q1_a1");
      // Four answers allow a 50:50, which goes on a second row.
      expect(body.components![1]!.components[0]!.custom_id).toBe("hint_q1");
    });

    it("adds wager buttons when wagers are on", () => {
      const quiz = makeQuizState({ rules: { speedBonus: false, streakBonus: false, confidence: true, tieBreaker: false } });
      const ids = buildQuestionButtons(quiz, choice, "open").flatMap((r) => r.components.map((b) => b.custom_id));
      expect(ids).toContain("answer_q1_a2_b");
      expect(ids).toHaveLength(9);
    });

    it("closes with disabled buttons, how many picked each, and the right one in green", () => {
      const quiz = makeQuizState({
        answers: [
          { userId: "u1", answerId: "a2", elapsedMs: 1 },
          { userId: "u2", answerId: "a2", elapsedMs: 1 },
          { userId: "u3", answerId: "a1", elapsedMs: 1 },
        ],
      });
      const body = buildQuestionMessage(quiz, choice, 1, "closed", undefined);
      const buttons = body.components!.flatMap((r) => r.components);

      expect(buttons.map((b) => b.label)).toEqual(["A · London — 1", "B · Paris — 2", "C · Rome — 0", "D · Madrid — 0"]);
      expect(buttons.every((b) => b.disabled)).toBe(true);
      expect(buttons[1]!.style).toBe(ButtonStyle.Success);
      expect(body.embeds![0]!.description).toContain("🔒 Closed · 3 answered");
    });

    it("shows a paused question with its buttons off", () => {
      const body = buildQuestionMessage(makeQuizState(), choice, 1, "paused", undefined);
      expect(body.embeds![0]!.description).toContain("⏸️ Paused");
      expect(body.components!.flatMap((r) => r.components).every((b) => b.disabled)).toBe(true);
    });

    it("gives typed questions an Answer button instead of answer buttons", () => {
      const typed: Question = { ...choice, type: "typed", hint: "City of light", acceptedAnswers: ["Paris"] };
      const body = buildQuestionMessage(makeQuizState({ rounds: [round, round] }), typed, 2, "open", undefined);
      const ids = body.components!.flatMap((r) => r.components.map((b) => b.custom_id));

      expect(ids).toEqual(["answertext_q1", "hint_q1"]);
      expect(body.embeds![0]!.title).toBe("Round 1 · Question 2");
      expect(body.embeds![0]!.description).not.toContain("Paris");
      expect(body.embeds![0]!.description).toContain("type your answer");
    });

    it("lists an order question's items in the shuffled order", () => {
      const order: Question = { ...choice, type: "order" };
      const quiz = makeQuizState({ displayOrders: { q1: ["a3", "a1", "a4", "a2"] } });
      const description = buildQuestionMessage(quiz, order, 1, "open", undefined).embeds![0]!.description!;
      expect(description).toContain("**A** · Rome\n**B** · London");
      expect(correctAnswerText(quiz, order)).toBe("B, D, A, C");
    });

    it("labels the tie-breaker", () => {
      const body = buildQuestionMessage(makeQuizState({ onlyUserIds: ["a"] }), choice, 1, "open", undefined);
      expect(body.embeds![0]!.title).toBe("⚔️ Tie-breaker!");
    });
  });

  describe("Discord length limits", () => {
    it("cuts text with an ellipsis only when it is too long", () => {
      expect(limitText("short", 10)).toBe("short");
      expect(limitText("abcdefghij", 5)).toBe("abcd…");
    });

    it("keeps whole lines that fit and counts the rest", () => {
      const lines = ["aaaa", "bbbb", "cccc", "dddd"];
      expect(fitLines(lines, 100, (n) => `+${n}`)).toBe("aaaa\nbbbb\ncccc\ndddd");
      // "bbbb" would fit on its own, but not with room kept for the note about the two lines after it.
      expect(fitLines(lines, 12, (n) => `+${n}`)).toBe("aaaa\n+3");
      expect(fitLines(lines, 14, (n) => `+${n}`)).toBe("aaaa\nbbbb\n+2");
    });

    it("keeps a very long question within the embed limit and still shows the countdown", () => {
      const long: Question = { ...choice, question: "x".repeat(10_000) };
      const description = buildQuestionMessage(makeQuizState({ questionEndsAt: 1_000 }), long, 1, "open", undefined).embeds[0]!
        .description!;
      expect(description.length).toBeLessThanOrEqual(MaxEmbedDescription);
      expect(description).toContain("<t:1:R>");
    });

    it("keeps a long explanation and a long typed answer within their limits", () => {
      const explained = { ...choice, explanation: "y".repeat(10_000) };
      expect(buildSummaryMessage(makeQuizState(), explained, 1, undefined).embeds![0]!.description!.length).toBeLessThanOrEqual(
        MaxEmbedDescription,
      );
      const reveal = buildRevealText(makeQuizState(), { ...choice, type: "typed" }, { userId: "u", text: "z".repeat(4000), elapsedMs: 0 });
      expect(reveal.length).toBeLessThanOrEqual(MaxContent);
    });

    it("never asks Discord to allow more than 100 mentions", () => {
      const tied = Array.from({ length: 150 }, (_, i) => `u${i}`);
      expect(buildTieBreakMessage(makeQuizState({ onlyUserIds: tied })).allowed_mentions?.users).toHaveLength(100);
    });
  });

  describe("reveal", () => {
    it("summarises the right answer, the explanation and who was knocked out", () => {
      const quiz = makeQuizState({ correctUsersForQuestion: ["u1"], lastEliminated: ["u2", "u3"] });
      const body = buildSummaryMessage(quiz, { ...choice, explanation: "It's on the Seine" }, 3, "https://exp");
      const embed = body.embeds![0]!;

      expect(embed.title).toBe("Answer for question 3");
      expect(embed.description).toBe(
        "1 got it right!\nThe correct answer was: B · Paris\nExplanation: It's on the Seine\n\nKnocked out: <@u2> and <@u3>",
      );
      expect(embed.image).toEqual({ url: "https://exp" });
      expect(body.allowed_mentions).toEqual({ parse: [] });
    });

    it("names who lost a life and who scored first in fastest finger", () => {
      const lives = makeQuizState({ format: "threeLives", correctUsersForQuestion: ["u1"], lastLostLife: ["u2"] });
      expect(buildSummaryMessage(lives, choice, 1, undefined).embeds![0]!.description).toContain("Lost a life: <@u2>");

      const fastest = makeQuizState({
        format: "fastestFinger",
        correctUsersForQuestion: ["slow", "fast"],
        lastPoints: { slow: 0, fast: 100 },
      });
      expect(buildSummaryMessage(fastest, choice, 1, undefined).embeds![0]!.description).toContain(
        "⚡ Fastest right answer: <@fast>",
      );
    });

    it("names the tie-break winner", () => {
      const body = buildSummaryMessage(makeQuizState({ tieBreakWinner: "u9" }), choice, 1, undefined);
      expect(body.embeds![0]!.description).toContain("<@u9> wins the quiz!");
    });

    it("tells a player privately what they got", () => {
      const quiz = makeQuizState({ correctUsersForQuestion: ["u1"], lastPoints: { u1: 150, u2: -50 } });
      expect(buildRevealText(quiz, choice, { userId: "u1", answerId: "a2", elapsedMs: 0 })).toBe(
        "✅ You answered B · Paris — right! +150 points",
      );
      expect(buildRevealText(quiz, choice, { userId: "u2", answerId: "a1", elapsedMs: 0 })).toBe(
        "❌ You answered A · London. The answer was B · Paris. Your wager cost 50 points.",
      );
    });

    it("describes typed and number answers", () => {
      const quiz = makeQuizState();
      expect(correctAnswerText(quiz, { ...choice, type: "typed", acceptedAnswers: ["Paris", "paree"] })).toBe("Paris");
      expect(correctAnswerText(quiz, { ...choice, type: "number", numericAnswer: 1969 })).toBe("1969");
      expect(buildRevealText(quiz, { ...choice, type: "typed" }, { userId: "u", text: "Lyon", elapsedMs: 0 })).toContain(
        "You answered Lyon.",
      );
    });

    it("falls back when a question is missing its answer", () => {
      const quiz = makeQuizState();
      expect(correctAnswerText(quiz, { ...choice, type: "typed", acceptedAnswers: undefined })).toBe("London");
      expect(correctAnswerText(quiz, { ...choice, type: "typed", acceptedAnswers: [], answers: [] })).toBe("");
      expect(correctAnswerText(quiz, { ...choice, type: "number" })).toBe("");
      expect(correctAnswerText(quiz, { ...choice, correctAnswerId: "gone" })).toBe("");
    });

    it("describes what a player picked, typed or ordered", () => {
      const quiz = makeQuizState();
      expect(playerAnswerText(quiz, choice, { userId: "u", answerId: "a3", elapsedMs: 0 })).toBe("C · Rome");
      expect(playerAnswerText(quiz, choice, { userId: "u", answerId: "gone", elapsedMs: 0 })).toBe("?");
      expect(playerAnswerText(quiz, { ...choice, type: "order" }, { userId: "u", text: "b a", elapsedMs: 0 })).toBe("B, A");
      expect(playerAnswerText(quiz, { ...choice, type: "typed" }, { userId: "u", elapsedMs: 0 })).toBe("");
    });

    it("names nobody as fastest when nobody scored in fastest finger", () => {
      const quiz = makeQuizState({ format: "fastestFinger", correctUsersForQuestion: ["u"], lastPoints: {} });
      expect(buildSummaryMessage(quiz, choice, 1, undefined).embeds![0]!.description).not.toContain("Fastest");
    });
  });

  describe("other edges", () => {
    it("averages a team over its members, counting a member with no score as zero", () => {
      const quiz = makeQuizState({ teams: { a: "red", b: "red" } });
      expect(teamScores(quiz, { a: 10 })).toEqual({ red: 5 });
    });

    it("says why first place stays shared when the tie could not be broken", () => {
      const tied = { totalScores: { a: 5, b: 5 } };
      expect(textOf(buildFinalResultsMessage(makeQuizState({ ...tied, tieUnbroken: "noQuestion" })))).toContain(
        "Every question was played, so no spare question remained for a tie-breaker.",
      );
      expect(textOf(buildFinalResultsMessage(makeQuizState({ ...tied, tieUnbroken: "nobodyRight" })))).toContain(
        "Nobody got the sudden-death question right, so the tie stands.",
      );
      expect(textOf(buildFinalResultsMessage(makeQuizState(tied)))).not.toContain("tie-breaker");
    });

    it("congratulates the last one standing in a knockout game, ahead of a knocked-out top scorer", () => {
      const quiz = makeQuizState({ format: "threeLives", totalScores: { out: 900, survivor: 100 }, eliminated: ["out"] });
      const text = textOf(buildFinalResultsMessage(quiz));
      expect(text).toContain("<@survivor> wins the quiz!");
      expect(text).toContain("🥇 <@survivor>");
      expect(text).toContain("🥈 <@out>");
    });

    it("shows team standings in the final results", () => {
      const quiz = makeQuizState({ teams: { a: "red" }, totalScores: { a: 5 } });
      expect(textOf(buildFinalResultsMessage(quiz))).toContain("Team standings\n**1.** <@&red> — 5 points");
    });

    it("titles round results without a name when the round is gone", () => {
      expect(textOf(buildRoundResultsMessage(resultsQuiz({ rounds: [], roundIndex: 0 })))).toContain("Round 1 results: \n");
    });

    it("announces a tie-breaker with nobody named when the tied list is missing", () => {
      const body = buildTieBreakMessage(makeQuizState({ onlyUserIds: undefined }));
      expect(body.allowed_mentions?.users).toEqual([]);
    });

    it("cuts an answer too long for a button label", () => {
      const long = { ...choice, answers: [{ answerId: "a1", answer: "x".repeat(200) }, ...choice.answers.slice(1)] };
      const [row] = buildQuestionButtons(makeQuizState(), long, "open");
      const label = row!.components[0]!.label!;
      expect(label).toHaveLength(80);
      expect(label.endsWith("…")).toBe(true);
    });

    it("shows a typed question's wager button and explanation while open, and no buttons once closed", () => {
      const quiz = makeQuizState({ rules: { speedBonus: false, streakBonus: false, confidence: true, tieBreaker: false } });
      const typed: Question = { ...choice, type: "number" };

      const open = buildQuestionMessage(quiz, typed, 1, "open", undefined);
      expect(open.components.flatMap((r) => r.components).map((b) => b.label)).toEqual(["✏️ Answer", "🔥 Wager"]);
      expect(open.embeds[0]!.description).toContain("Press **Answer** and type a number.");
      expect(open.embeds[0]!.description).toContain("🔥 buttons wager");

      expect(buildQuestionButtons(quiz, typed, "closed")).toEqual([]);
      expect(buildQuestionMessage(quiz, typed, 1, "paused", undefined).embeds[0]!.description).not.toContain("🔥 buttons wager");
    });
  });
});
