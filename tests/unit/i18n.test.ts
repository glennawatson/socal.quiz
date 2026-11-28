import { describe, expect, it } from "vitest";
import { joinNames, points, resolveLocale, SupportedLocales, t } from "../../src/handlers/i18n.js";

describe("i18n", () => {
  it("picks the closest supported language", () => {
    expect(resolveLocale("es-ES")).toBe("es");
    expect(resolveLocale("en-GB")).toBe("en");
    expect(resolveLocale("ja")).toBe("en");
    expect(resolveLocale(undefined)).toBe("en");
    expect(SupportedLocales).toEqual(["en", "es", "fr", "de"]);
  });

  it("fills placeholders and leaves unknown ones", () => {
    expect(t("en", "roundStart", { number: 1, count: 3, name: "Music" })).toBe("Round 1 of 3: Music");
    expect(t("fr", "correctCount", { count: 2 })).toBe("2 ont trouvé !");
    expect(t("en", "roundStart", { number: 1 })).toBe("Round 1 of {count}: {name}");
  });

  it("formats points and lists in each language", () => {
    expect(points("en", 1)).toBe("1 point");
    expect(points("de", 5)).toBe("5 Punkte");
    expect(joinNames("en", ["a", "b", "c"])).toBe("a, b, and c");
    expect(joinNames("es", ["a", "b"])).toBe("a y b");
  });
});
