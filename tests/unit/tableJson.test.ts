import { describe, expect, it } from "vitest";
import { fromJsonProperties, toJsonProperties } from "../../src/util/tableJson.ts";

describe("tableJson", () => {
  it("stores nothing for undefined", () => {
    expect(toJsonProperties("rounds", undefined)).toEqual({});
  });

  it("stores a small value in one part", () => {
    expect(toJsonProperties("rounds", [1, 2])).toEqual({ roundsJson0: "[1,2]", roundsJsonParts: 1 });
  });

  it("splits large values under the 32K character property limit and reads them back", () => {
    const value = Array.from({ length: 5000 }, (_, i) => ({ id: i, text: "x".repeat(10) }));
    const properties = toJsonProperties("questions", value);

    expect(properties.questionsJsonParts).toBeGreaterThan(1);
    for (const [key, part] of Object.entries(properties)) {
      if (key !== "questionsJsonParts") {
        expect((part as string).length).toBeLessThanOrEqual(30000);
      }
    }
    expect(fromJsonProperties(properties, "questions")).toEqual(value);
  });

  it("round-trips an empty list", () => {
    expect(fromJsonProperties(toJsonProperties("rounds", []), "rounds")).toEqual([]);
  });

  it("reads older rows that kept the value under its plain name", () => {
    expect(fromJsonProperties({ rounds: [{ name: "a" }] }, "rounds")).toEqual([{ name: "a" }]);
    expect(fromJsonProperties({ rounds: '[{"name":"b"}]' }, "rounds")).toEqual([{ name: "b" }]);
  });

  it("returns undefined when the value is missing", () => {
    expect(fromJsonProperties({}, "rounds")).toBeUndefined();
    expect(fromJsonProperties({ rounds: null }, "rounds")).toBeUndefined();
  });

  it("treats a part that is not text as empty", () => {
    expect(fromJsonProperties({ roundsJson0: "[1]", roundsJson1: 5, roundsJsonParts: 2 }, "rounds")).toEqual([1]);
  });
});
