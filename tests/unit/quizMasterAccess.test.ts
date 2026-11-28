import { beforeEach, describe, expect, it, vi } from "vitest";
import { Routes } from "discord-api-types/v10";
import { canManageGuild, QuizMasterAccess } from "../../src/util/quizMasterAccess.js";
import { defaultQuizConfig } from "../../src/quizConfig.interfaces.js";

const manageGuild = (1n << 5n).toString();
const administrator = (1n << 3n).toString();

describe("canManageGuild", () => {
  it("accepts Manage Server or Administrator", () => {
    expect(canManageGuild(manageGuild)).toBe(true);
    expect(canManageGuild(administrator)).toBe(true);
  });

  it("rejects other or missing permissions", () => {
    expect(canManageGuild("2048")).toBe(false);
    expect(canManageGuild("0")).toBe(false);
    expect(canManageGuild(undefined)).toBe(false);
  });
});

describe("QuizMasterAccess", () => {
  let configuredRole: string | undefined;
  let rest: { get: ReturnType<typeof vi.fn> };
  let access: QuizMasterAccess;

  beforeEach(() => {
    configuredRole = undefined;
    rest = { get: vi.fn().mockResolvedValue([]) };
    const configStorage = {
      getEffectiveConfig: vi.fn(async () => ({ ...defaultQuizConfig, quizMasterRoleId: configuredRole })),
    };
    access = new QuizMasterAccess(configStorage as never, rest as never);
  });

  describe("getRoleId", () => {
    it("uses the configured Discord role without asking Discord", async () => {
      configuredRole = "configured";
      expect(await access.getRoleId("guild")).toBe("configured");
      expect(rest.get).not.toHaveBeenCalled();
    });

    it("falls back to a Discord role with a quizmaster name", async () => {
      rest.get.mockResolvedValue([
        { id: "everyone", name: "@everyone" },
        { id: "legacy", name: "QuizAdmin" },
      ]);

      expect(await access.getRoleId("guild")).toBe("legacy");
      expect(rest.get).toHaveBeenCalledWith(Routes.guildRoles("guild"));
    });

    it("returns undefined when the guild has no quizmaster role", async () => {
      expect(await access.getRoleId("guild")).toBeUndefined();
    });

    it("returns undefined when Discord cannot list roles", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      rest.get.mockRejectedValue(new Error("Missing Access"));
      expect(await access.getRoleId("guild")).toBeUndefined();
    });
  });

  describe("isQuizMaster", () => {
    it("lets the owner and server managers in without a role", async () => {
      expect(await access.isQuizMaster("guild", { roles: [], isOwner: true })).toBe(true);
      expect(await access.isQuizMaster("guild", { roles: [], permissions: manageGuild })).toBe(true);
    });

    it("lets members of the quizmaster role in and keeps others out", async () => {
      configuredRole = "qm";
      expect(await access.isQuizMaster("guild", { roles: ["other", "qm"], permissions: "0" })).toBe(true);
      expect(await access.isQuizMaster("guild", { roles: ["other"], permissions: "0" })).toBe(false);
    });

    it("keeps everyone else out when there is no quizmaster role", async () => {
      expect(await access.isQuizMaster("guild", { roles: ["other"] })).toBe(false);
    });
  });

  describe("isUserQuizMaster", () => {
    it("trusts the user's own guild list for owners and managers", async () => {
      expect(await access.isUserQuizMaster("guild", "user", { isOwner: true })).toBe(true);
      expect(await access.isUserQuizMaster("guild", "user", { permissions: manageGuild })).toBe(true);
      expect(rest.get).not.toHaveBeenCalled();
    });

    it("looks the member up through the bot to check their Discord roles", async () => {
      configuredRole = "qm";
      rest.get.mockResolvedValue({ roles: ["qm"] });

      expect(await access.isUserQuizMaster("guild", "user", { permissions: "0" })).toBe(true);
      expect(rest.get).toHaveBeenCalledWith(Routes.guildMember("guild", "user"));
    });

    it("refuses when the member cannot be found", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      rest.get.mockRejectedValue(new Error("Unknown Member"));

      expect(await access.isUserQuizMaster("guild", "user", { permissions: "0" })).toBe(false);
    });
  });
});
