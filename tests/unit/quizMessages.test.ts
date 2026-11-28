import { describe, expect, it } from "vitest";
import { ComponentType, MessageFlags } from "discord-api-types/v10";
import {
  buildFinalResultsMessage,
  buildRoundResultsMessage,
  buildRoundStartMessage,
  formatLeaderboard,
} from "../../src/handlers/quizMessages.js";
import type { QuizRound } from "../../src/handlers/quizState.interfaces.js";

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

describe("quizMessages", () => {
  it("sends results as Components V2 messages", () => {
    const body = buildRoundResultsMessage(round, 1, {}, {});
    expect(body.flags).toBe(MessageFlags.IsComponentsV2);
    expect(body.content).toBeUndefined();
    expect(body.embeds).toBeUndefined();
  });

  it("formats a leaderboard with ranks and points", () => {
    expect(formatLeaderboard({ b: 1, a: 3 })).toBe("**1.** <@a> — 3 points\n**2.** <@b> — 1 point");
  });

  it("says when nobody answered", () => {
    expect(formatLeaderboard({})).toBe("Nobody answered this time.");
  });

  it("cuts a long leaderboard off at 25 players", () => {
    const scores = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`u${i}`, 30 - i]));
    const text = formatLeaderboard(scores);
    expect(text.split("\n")).toHaveLength(26);
    expect(text.endsWith("…and 5 more")).toBe(true);
  });

  it("announces a round with its question count and time", () => {
    const text = textOf(buildRoundStartMessage({ ...round, questions: [{} as never, {} as never] }, 2, 3, 15000));
    expect(text).toContain("Round 2 of 3: Science");
    expect(text).toContain("2 questions, 15 seconds each");
  });

  it("prefers the round's own question time and handles a single question", () => {
    const text = textOf(buildRoundStartMessage({ ...round, questionTimeMs: 30000, questions: [{} as never] }, 1, 1, 5000));
    expect(text).toContain("1 question, 30 seconds each");
  });

  it("shows the round scores and the game totals", () => {
    const text = textOf(buildRoundResultsMessage(round, 1, { a: 2 }, { a: 5, b: 4 }));
    expect(text).toContain("Round 1 results: Science");
    expect(text).toContain("**1.** <@a> — 2 points");
    expect(text).toContain("### Game totals");
    expect(text).toContain("**2.** <@b> — 4 points");
  });

  it("congratulates the winner, shows the top three with medals, and only pings them", () => {
    const body = buildFinalResultsMessage({ a: 9, b: 7, c: 5, d: 2 });
    const text = textOf(body);

    expect(text).toContain("🎉 Congratulations!");
    expect(text).toContain("<@a> wins the quiz!");
    expect(text).toContain("🥇 <@a> — 9 points\n🥈 <@b> — 7 points\n🥉 <@c> — 5 points");
    expect(text).toContain("**4.** <@d> — 2 points");
    expect(body.allowed_mentions).toEqual({ users: ["a", "b", "c"] });
  });

  it("names everyone tied for first", () => {
    const text = textOf(buildFinalResultsMessage({ a: 3, b: 3 }));
    expect(text).toContain("<@a> and <@b> share first place in the quiz!");
    expect(text).toContain("🥇 <@a> — 3 points\n🥇 <@b> — 3 points");
  });

  it("thanks players when nobody scored", () => {
    const body = buildFinalResultsMessage({ a: 0 });
    expect(textOf(body)).toContain("Nobody scored this time.");
    expect(body.allowed_mentions).toEqual({ users: [] });
  });
});
