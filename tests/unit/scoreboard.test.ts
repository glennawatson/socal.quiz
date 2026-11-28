import { describe, expect, it } from "vitest";
import { addScores, formatPoints, rankScores, topThree } from "../../src/handlers/scoreboard.js";

describe("scoreboard", () => {
  it("ranks highest first and gives tied scores the same rank", () => {
    expect(rankScores({ carol: 3, alice: 5, bob: 5, dave: 1 })).toEqual([
      { userId: "alice", score: 5, rank: 1 },
      { userId: "bob", score: 5, rank: 1 },
      { userId: "carol", score: 3, rank: 3 },
      { userId: "dave", score: 1, rank: 4 },
    ]);
  });

  it("ranks an empty scoreboard as empty", () => {
    expect(rankScores({})).toEqual([]);
  });

  it("adds round points onto the totals without changing either input", () => {
    const total = { alice: 2 };
    const round = { alice: 1, bob: 3 };

    expect(addScores(total, round)).toEqual({ alice: 3, bob: 3 });
    expect(total).toEqual({ alice: 2 });
  });

  it("puts everyone ranked third or better with points on the podium", () => {
    expect(topThree({ a: 4, b: 4, c: 2, d: 1, e: 0 }).map((e) => e.userId)).toEqual(["a", "b", "c"]);
  });

  it("leaves players with no points off the podium", () => {
    expect(topThree({ a: 0, b: 0 })).toEqual([]);
  });

  it("pluralises points", () => {
    expect(formatPoints(1)).toBe("1 point");
    expect(formatPoints(0)).toBe("0 points");
    expect(formatPoints(7)).toBe("7 points");
  });
});
