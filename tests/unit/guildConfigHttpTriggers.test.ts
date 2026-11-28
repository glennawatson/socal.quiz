import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HttpRequest, HttpResponseInit, InvocationContext } from "@azure/functions";
import {
  getGuildConfigHandler,
  getGuildRolesHandler,
  upsertGuildConfigHandler,
} from "../../src/functions/guildConfigHttpTriggers.ts";
import { Config } from "../../src/util/config.ts";
import * as authHelper from "../../src/util/authHelper.ts";
import type { GuildQuizConfig } from "../../shared/quizConfig.interfaces.ts";

vi.mock("../../src/util/authHelper.ts", () => ({
  validateAuthAndQuizMasterAccess: vi.fn(),
  isErrorResponse: vi.fn(),
}));

const validateAuthMock = vi.mocked(authHelper.validateAuthAndQuizMasterAccess);
const isErrorResponseMock = vi.mocked(authHelper.isErrorResponse);

const mockGuildQuizConfigStorage = {
  getConfig: vi.fn(),
  upsertConfig: vi.fn(),
  initialize: vi.fn(),
};

const createMockHttpRequest = (
  options: {
    method?: string;
    query?: Record<string, string>;
    body?: string;
  } = {},
): HttpRequest => {
  const queryMap = new Map(Object.entries(options.query ?? {}));
  return {
    method: options.method ?? "GET",
    url: "http://localhost:7071/api/guildConfig",
    headers: new Map<string, string>(),
    query: {
      get: (key: string) => queryMap.get(key) ?? null,
      getAll: (key: string) => {
        const val = queryMap.get(key);
        return val ? [val] : [];
      },
    },
    text: async () => options.body ?? "",
  } as unknown as HttpRequest;
};

const createMockContext = (): InvocationContext =>
  ({
    log: vi.fn(),
    error: vi.fn(),
  }) as unknown as InvocationContext;

describe("guildConfigHttpTriggers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGuildQuizConfigStorage.getConfig.mockReset().mockResolvedValue(undefined);
    mockGuildQuizConfigStorage.upsertConfig.mockReset();
    (Config as any).guildQuizConfigStorage = mockGuildQuizConfigStorage;
    (Config as any)["_initialized"] = true;
    (Config as any)["_initializePromise"] = Promise.resolve(Config);
  });

  describe("getGuildConfigHandler", () => {
    it("should return auth error when authentication fails", async () => {
      const authError: HttpResponseInit = {
        status: 401,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("Authorization token is missing"),
      };
      validateAuthMock.mockResolvedValue(authError);
      isErrorResponseMock.mockReturnValue(true);

      const req = createMockHttpRequest();
      const context = createMockContext();

      const response = await getGuildConfigHandler(req, context);

      expect(response.status).toBe(401);
      expect(response.body).toBe(JSON.stringify("Authorization token is missing"));
    });

    it("should return config with default scope when no scope provided", async () => {
      const authSuccess = { userId: "user-1", guildId: "guild-1", canManageGuild: false };
      validateAuthMock.mockResolvedValue(authSuccess);
      isErrorResponseMock.mockReturnValue(false);

      const mockConfig: GuildQuizConfig = {
        guildId: "guild-1",
        scope: "default",
        defaultQuestionShowTimeMs: 10000,
      };
      mockGuildQuizConfigStorage.getConfig.mockResolvedValue(mockConfig);

      const req = createMockHttpRequest();
      const context = createMockContext();

      const response = await getGuildConfigHandler(req, context);

      expect(response.status).toBe(200);
      expect(response.body).toBe(JSON.stringify(mockConfig));
      expect(mockGuildQuizConfigStorage.getConfig).toHaveBeenCalledWith("guild-1", "default");
    });

    it("should return config with custom scope when scope provided", async () => {
      const authSuccess = { userId: "user-1", guildId: "guild-1", canManageGuild: false };
      validateAuthMock.mockResolvedValue(authSuccess);
      isErrorResponseMock.mockReturnValue(false);

      const mockConfig: GuildQuizConfig = {
        guildId: "guild-1",
        scope: "my-bank",
      };
      mockGuildQuizConfigStorage.getConfig.mockResolvedValue(mockConfig);

      const req = createMockHttpRequest({ query: { scope: "my-bank" } });
      const context = createMockContext();

      const response = await getGuildConfigHandler(req, context);

      expect(response.status).toBe(200);
      expect(response.body).toBe(JSON.stringify(mockConfig));
      expect(mockGuildQuizConfigStorage.getConfig).toHaveBeenCalledWith("guild-1", "my-bank");
    });

    it("should return null when no config exists", async () => {
      const authSuccess = { userId: "user-1", guildId: "guild-1", canManageGuild: false };
      validateAuthMock.mockResolvedValue(authSuccess);
      isErrorResponseMock.mockReturnValue(false);

      mockGuildQuizConfigStorage.getConfig.mockResolvedValue(undefined);

      const req = createMockHttpRequest();
      const context = createMockContext();

      const response = await getGuildConfigHandler(req, context);

      expect(response.status).toBe(200);
      expect(response.body).toBe(JSON.stringify(null));
    });

    it("should return 500 on storage error", async () => {
      const authSuccess = { userId: "user-1", guildId: "guild-1", canManageGuild: false };
      validateAuthMock.mockResolvedValue(authSuccess);
      isErrorResponseMock.mockReturnValue(false);

      mockGuildQuizConfigStorage.getConfig.mockRejectedValue(new Error("Storage failure"));

      const req = createMockHttpRequest();
      const context = createMockContext();

      const response = await getGuildConfigHandler(req, context);

      expect(response.status).toBe(500);
      expect(response.body).toBe(JSON.stringify("Error retrieving guild config"));
      expect(context.error).toHaveBeenCalled();
    });
  });

  describe("upsertGuildConfigHandler", () => {
    it("should return auth error when authentication fails", async () => {
      const authError: HttpResponseInit = {
        status: 401,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("Authorization token is missing"),
      };
      validateAuthMock.mockResolvedValue(authError);
      isErrorResponseMock.mockReturnValue(true);

      const req = createMockHttpRequest({ method: "PUT" });
      const context = createMockContext();

      const response = await upsertGuildConfigHandler(req, context);

      expect(response.status).toBe(401);
    });

    it("should return 400 for invalid JSON body", async () => {
      const authSuccess = { userId: "user-1", guildId: "guild-1", canManageGuild: false };
      validateAuthMock.mockResolvedValue(authSuccess);
      isErrorResponseMock.mockReturnValue(false);

      const req = createMockHttpRequest({ method: "PUT", body: "not-json{{{" });
      const context = createMockContext();

      const response = await upsertGuildConfigHandler(req, context);

      expect(response.status).toBe(400);
      expect(response.body).toBe(JSON.stringify("Invalid JSON body"));
    });

    it("should return 400 when scope is missing", async () => {
      const authSuccess = { userId: "user-1", guildId: "guild-1", canManageGuild: false };
      validateAuthMock.mockResolvedValue(authSuccess);
      isErrorResponseMock.mockReturnValue(false);

      const body = JSON.stringify({ guildId: "guild-1" });
      const req = createMockHttpRequest({ method: "PUT", body });
      const context = createMockContext();

      const response = await upsertGuildConfigHandler(req, context);

      expect(response.status).toBe(400);
      expect(response.body).toBe(JSON.stringify("Required field: scope"));
    });

    it("should return 200 on successful upsert", async () => {
      const authSuccess = { userId: "user-1", guildId: "guild-1", canManageGuild: false };
      validateAuthMock.mockResolvedValue(authSuccess);
      isErrorResponseMock.mockReturnValue(false);

      mockGuildQuizConfigStorage.upsertConfig.mockResolvedValue(undefined);

      const configBody: GuildQuizConfig = {
        guildId: "ignored",
        scope: "my-scope",
        defaultQuestionShowTimeMs: 5000,
      };
      const req = createMockHttpRequest({ method: "PUT", body: JSON.stringify(configBody) });
      const context = createMockContext();

      const response = await upsertGuildConfigHandler(req, context);

      expect(response.status).toBe(200);
      expect(response.body).toBe(JSON.stringify("Config updated successfully"));
      // guildId should be overwritten with the auth-derived guildId
      expect(mockGuildQuizConfigStorage.upsertConfig).toHaveBeenCalledWith(
        expect.objectContaining({ guildId: "guild-1", scope: "my-scope" }),
      );
    });

    it("should return 500 on storage error", async () => {
      const authSuccess = { userId: "user-1", guildId: "guild-1", canManageGuild: false };
      validateAuthMock.mockResolvedValue(authSuccess);
      isErrorResponseMock.mockReturnValue(false);

      mockGuildQuizConfigStorage.upsertConfig.mockRejectedValue(new Error("Storage failure"));

      const configBody: GuildQuizConfig = {
        guildId: "guild-1",
        scope: "my-scope",
      };
      const req = createMockHttpRequest({ method: "PUT", body: JSON.stringify(configBody) });
      const context = createMockContext();

      const response = await upsertGuildConfigHandler(req, context);

      expect(response.status).toBe(500);
      expect(response.body).toBe(JSON.stringify("Error updating guild config"));
      expect(context.error).toHaveBeenCalled();
    });

    it("should stop a quizmaster without manage rights from changing the quizmaster role", async () => {
      validateAuthMock.mockResolvedValue({ userId: "user-1", guildId: "guild-1", canManageGuild: false });
      isErrorResponseMock.mockReturnValue(false);
      mockGuildQuizConfigStorage.getConfig.mockResolvedValue({ guildId: "guild-1", scope: "default", quizMasterRoleId: "old" });

      const body = JSON.stringify({ guildId: "guild-1", scope: "default", quizMasterRoleId: "new" });
      const response = await upsertGuildConfigHandler(createMockHttpRequest({ method: "PUT", body }), createMockContext());

      expect(response.status).toBe(403);
      expect(mockGuildQuizConfigStorage.upsertConfig).not.toHaveBeenCalled();
    });

    it("should let a quizmaster save other settings while keeping the role", async () => {
      validateAuthMock.mockResolvedValue({ userId: "user-1", guildId: "guild-1", canManageGuild: false });
      isErrorResponseMock.mockReturnValue(false);
      mockGuildQuizConfigStorage.getConfig.mockResolvedValue({ guildId: "guild-1", scope: "default", quizMasterRoleId: "old" });
      mockGuildQuizConfigStorage.upsertConfig.mockResolvedValue(undefined);

      const body = JSON.stringify({ guildId: "guild-1", scope: "default", quizMasterRoleId: "old", summaryDurationMs: 1 });
      const response = await upsertGuildConfigHandler(createMockHttpRequest({ method: "PUT", body }), createMockContext());

      expect(response.status).toBe(200);
    });

    it("should let a server manager change the quizmaster role", async () => {
      validateAuthMock.mockResolvedValue({ userId: "user-1", guildId: "guild-1", canManageGuild: true });
      isErrorResponseMock.mockReturnValue(false);
      mockGuildQuizConfigStorage.upsertConfig.mockResolvedValue(undefined);

      const body = JSON.stringify({ guildId: "guild-1", scope: "default", quizMasterRoleId: "new" });
      const response = await upsertGuildConfigHandler(createMockHttpRequest({ method: "PUT", body }), createMockContext());

      expect(response.status).toBe(200);
      expect(mockGuildQuizConfigStorage.upsertConfig).toHaveBeenCalledWith(
        expect.objectContaining({ quizMasterRoleId: "new" }),
      );
    });

    it("stops a quizmaster without manage rights from changing the champion role, which the bot hands out", async () => {
      validateAuthMock.mockResolvedValue({ userId: "user-1", guildId: "guild-1", canManageGuild: false });
      isErrorResponseMock.mockReturnValue(false);
      mockGuildQuizConfigStorage.getConfig.mockResolvedValue({ guildId: "guild-1", scope: "default", winnerRoleId: "champ" });

      const body = JSON.stringify({ guildId: "guild-1", scope: "default", winnerRoleId: "moderators" });
      const response = await upsertGuildConfigHandler(createMockHttpRequest({ method: "PUT", body }), createMockContext());

      expect(response.status).toBe(403);
      expect(response.body).toBe(JSON.stringify("Only server managers can change the quizmaster and champion roles"));
      expect(mockGuildQuizConfigStorage.upsertConfig).not.toHaveBeenCalled();
    });

    it("refuses a schedule for a channel outside this server", async () => {
      validateAuthMock.mockResolvedValue({ userId: "user-1", guildId: "guild-1", canManageGuild: true });
      isErrorResponseMock.mockReturnValue(false);
      (Config as any).rest = { get: vi.fn().mockResolvedValue([{ id: "c", type: 0, name: "quiz", position: 0 }]) };

      const body = JSON.stringify({
        scope: "default",
        schedules: [{ scheduleId: "s", bankName: "B", channelId: "elsewhere", daysOfWeek: [1], timeUtc: "10:00" }],
      });
      const response = await upsertGuildConfigHandler(createMockHttpRequest({ method: "PUT", body }), createMockContext());

      expect(response.status).toBe(400);
      expect((Config as any).rest.get).toHaveBeenCalledWith("/guilds/guild-1/channels");
      expect(mockGuildQuizConfigStorage.upsertConfig).not.toHaveBeenCalled();
    });

    it("keeps what the bot tracks: the current winners and when each schedule last ran", async () => {
      validateAuthMock.mockResolvedValue({ userId: "user-1", guildId: "guild-1", canManageGuild: true });
      isErrorResponseMock.mockReturnValue(false);
      (Config as any).rest = { get: vi.fn().mockResolvedValue([{ id: "c", type: 0, name: "quiz", position: 0 }]) };
      mockGuildQuizConfigStorage.getConfig.mockResolvedValue({
        guildId: "guild-1",
        scope: "default",
        lastWinnerUserIds: ["champ"],
        schedules: [{ scheduleId: "s1", bankName: "B", channelId: "c", daysOfWeek: [1], timeUtc: "10:00", lastRunUtc: "then", eventCreatedForUtc: "soon" }],
      });

      const body = JSON.stringify({
        scope: "default",
        lastWinnerUserIds: ["me"],
        schedules: [
          { scheduleId: "s1", bankName: "B2", channelId: "c", daysOfWeek: [2], timeUtc: "11:00", lastRunUtc: "forged" },
          { scheduleId: "s2", bankName: "New", channelId: "c", daysOfWeek: [3], timeUtc: "12:00" },
        ],
      });
      await upsertGuildConfigHandler(createMockHttpRequest({ method: "PUT", body }), createMockContext());

      const saved = mockGuildQuizConfigStorage.upsertConfig.mock.calls[0]![0] as GuildQuizConfig;
      expect(saved.lastWinnerUserIds).toEqual(["champ"]);
      expect(saved.schedules).toEqual([
        { scheduleId: "s1", bankName: "B2", channelId: "c", daysOfWeek: [2], timeUtc: "11:00", lastRunUtc: "then", eventCreatedForUtc: "soon" },
        { scheduleId: "s2", bankName: "New", channelId: "c", daysOfWeek: [3], timeUtc: "12:00", lastRunUtc: undefined, eventCreatedForUtc: undefined },
      ]);
    });
  });

  describe("getGuildRolesHandler", () => {
    it("should return auth error when authentication fails", async () => {
      validateAuthMock.mockResolvedValue({ status: 401 });
      isErrorResponseMock.mockReturnValue(true);

      const response = await getGuildRolesHandler(createMockHttpRequest(), createMockContext());

      expect(response.status).toBe(401);
    });

    it("should list assignable roles highest first, leaving out @everyone and managed roles", async () => {
      validateAuthMock.mockResolvedValue({ userId: "user-1", guildId: "guild-1", canManageGuild: true });
      isErrorResponseMock.mockReturnValue(false);
      (Config as any).rest = {
        get: vi.fn().mockResolvedValue([
          { id: "guild-1", name: "@everyone", colors: { primary_color: 0 }, position: 0, managed: false },
          { id: "bot", name: "Quiz Bot", colors: { primary_color: 0 }, position: 5, managed: true },
          { id: "low", name: "Players", colors: { primary_color: 1 }, position: 1, managed: false },
          { id: "high", name: "Quiz Master", colors: { primary_color: 2 }, position: 3, managed: false },
        ]),
      };

      const response = await getGuildRolesHandler(createMockHttpRequest(), createMockContext());

      expect(response.status).toBe(200);
      expect(JSON.parse(response.body as string)).toEqual({
        canManageGuild: true,
        roles: [
          { id: "high", name: "Quiz Master", color: 2 },
          { id: "low", name: "Players", color: 1 },
        ],
      });
    });

    it("should return 500 when Discord fails", async () => {
      validateAuthMock.mockResolvedValue({ userId: "user-1", guildId: "guild-1", canManageGuild: true });
      isErrorResponseMock.mockReturnValue(false);
      (Config as any).rest = { get: vi.fn().mockRejectedValue(new Error("Discord down")) };
      const context = createMockContext();

      const response = await getGuildRolesHandler(createMockHttpRequest(), context);

      expect(response.status).toBe(500);
      expect(context.error).toHaveBeenCalled();
    });
  });
});
