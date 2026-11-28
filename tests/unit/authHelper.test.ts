import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  HttpRequest,
  type HttpResponseInit,
  InvocationContext,
} from "@azure/functions";

vi.mock("../../src/util/config.ts", () => ({
  Config: {
    initialize: vi.fn().mockResolvedValue({}),
    quizMasterAccess: {
      // Owners count as quizmasters, as in QuizMasterAccess; tests override for role members.
      isUserQuizMaster: vi.fn(async (_guildId: string, _userId: string, from: { isOwner?: boolean }) => from.isOwner === true),
    },
  },
}));

import { Config } from "../../src/util/config.ts";

const notQuizMaster = {
  status: 403,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify("Only quizmasters can edit this server's quizzes"),
};

import {
  validateAuthAndQuizMasterAccess,
  validateAuth,
  isErrorResponse,
  isValidationSuccess,
  forgetSignIn,
  signedInUser,
  type AuthResult,
} from "../../src/util/authHelper.ts";
import { Temporal } from "temporal-polyfill";

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

const setupMocks = () => {
  process.env.CLIENT_ID = "test-client-id";
  process.env.CLIENT_SECRET = "test-client-secret";
  process.env.REDIRECT_URI = "http://localhost/callback";
};

const createMockHttpRequest = (
  headers: Record<string, string>,
  queryParams: Record<string, string>,
): HttpRequest =>
  ({
    headers: new Map(Object.entries(headers)),
    query: new Map(Object.entries(queryParams)),
  }) as any as HttpRequest;

const createMockInvocationContext = (): InvocationContext =>
  ({
    log: vi.fn(),
    error: vi.fn(),
  }) as any as InvocationContext;

describe("Auth Helper", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockReset();
    forgetSignIn();
    setupMocks();
  });

  describe("validateAuthAndQuizMasterAccess", () => {
    let mockHttpRequest: HttpRequest;
    let mockInvocationContext: InvocationContext;

    beforeEach(() => {
      mockInvocationContext = createMockInvocationContext();
    });

    it("should return 401 if Authorization header is missing", async () => {
      mockHttpRequest = createMockHttpRequest({}, { guildId: "test-guild" });

      const result = await validateAuthAndQuizMasterAccess(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(result).toEqual({
        status: 401,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("Authorization token is missing"),
      });
    });

    it("should return 401 if token is invalid", async () => {
      mockHttpRequest = createMockHttpRequest(
        { Authorization: "Bearer " },
        { guildId: "test-guild" },
      );

      const result = await validateAuthAndQuizMasterAccess(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(result).toEqual({
        status: 401,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("Invalid token"),
      });
    });

    it("should return 400 if guildId is missing", async () => {
      mockHttpRequest = createMockHttpRequest(
        { Authorization: "Bearer test-token" },
        {},
      );

      const result = await validateAuthAndQuizMasterAccess(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(result).toEqual({
        status: 400,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("Required field: guildId"),
      });
    });

    it("should let a member of the quizmaster role in, without manage rights", async () => {
      mockHttpRequest = createMockHttpRequest({ Authorization: "Bearer test-token" }, { guildId: "test-guild" });
      mockFetch
        .mockResolvedValueOnce({ ok: true, json: async () => [{ id: "test-guild", owner: false, permissions: "0" }] })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "test-user" }) });
      vi.mocked(Config.quizMasterAccess.isUserQuizMaster).mockResolvedValueOnce(true);

      const result = await validateAuthAndQuizMasterAccess(mockHttpRequest, mockInvocationContext);

      expect(Config.quizMasterAccess.isUserQuizMaster).toHaveBeenCalledWith("test-guild", "test-user", {
        isOwner: false,
        permissions: "0",
      });
      expect(result).toEqual({ userId: "test-user", guildId: "test-guild", canManageGuild: false });
    });

    it("should report manage rights for a member with Manage Server", async () => {
      mockHttpRequest = createMockHttpRequest({ Authorization: "Bearer test-token" }, { guildId: "test-guild" });
      const manageGuild = (1n << 5n).toString();
      mockFetch
        .mockResolvedValueOnce({ ok: true, json: async () => [{ id: "test-guild", owner: false, permissions: manageGuild }] })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "test-user" }) });
      vi.mocked(Config.quizMasterAccess.isUserQuizMaster).mockResolvedValueOnce(true);

      const result = await validateAuthAndQuizMasterAccess(mockHttpRequest, mockInvocationContext);

      expect(result).toEqual({ userId: "test-user", guildId: "test-guild", canManageGuild: true });
    });

    it("should return 403 if user is not a quizmaster", async () => {
      mockHttpRequest = createMockHttpRequest(
        { Authorization: "Bearer test-token" },
        { guildId: "test-guild" },
      );

      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => [{ id: "test-guild", owner: false }],
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ id: "test-user" }),
        });

      const result = await validateAuthAndQuizMasterAccess(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(result).toEqual(notQuizMaster);
    });

    it("should return 400 if user guilds response is not ok", async () => {
      mockHttpRequest = createMockHttpRequest(
        { Authorization: "Bearer test-token" },
        { guildId: "test-guild" },
      );

      mockFetch.mockResolvedValueOnce({
        ok: false,
        statusText: "Forbidden",
      });

      const result = await validateAuthAndQuizMasterAccess(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(result).toEqual({
        status: 400,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("Could not get the user guilds"),
      });
    });

    it("should return 400 if user details response is not ok", async () => {
      mockHttpRequest = createMockHttpRequest(
        { Authorization: "Bearer test-token" },
        { guildId: "test-guild" },
      );

      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => [{ id: "test-guild", owner: true }],
        })
        .mockResolvedValueOnce({
          ok: false,
          statusText: "Unauthorized",
        });

      const result = await validateAuthAndQuizMasterAccess(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(result).toEqual({
        status: 400,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("Could not get the user details"),
      });
    });

    it("should return 403 if guild is not found in user guilds", async () => {
      mockHttpRequest = createMockHttpRequest(
        { Authorization: "Bearer test-token" },
        { guildId: "test-guild" },
      );

      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => [{ id: "other-guild", owner: true }],
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ id: "test-user" }),
        });

      const result = await validateAuthAndQuizMasterAccess(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(result).toEqual(notQuizMaster);
    });

    it("should return userId and guildId if user owns the guild", async () => {
      mockHttpRequest = createMockHttpRequest(
        { Authorization: "Bearer test-token" },
        { guildId: "test-guild" },
      );

      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => [{ id: "test-guild", owner: true }],
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ id: "test-user" }),
        });

      const result = await validateAuthAndQuizMasterAccess(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(result).toEqual({ userId: "test-user", guildId: "test-guild", canManageGuild: true });
    });

    it("reports a failure to reach Discord as a temporary problem, not a bad sign-in", async () => {
      mockHttpRequest = createMockHttpRequest(
        { Authorization: "Bearer test-token" },
        { guildId: "test-guild" },
      );

      mockFetch.mockRejectedValue(new Error("network down"));

      const result = await validateAuthAndQuizMasterAccess(
        mockHttpRequest,
        mockInvocationContext,
      );

      expect(result).toEqual({
        status: 503,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("Could not check your access right now. Try again shortly."),
      });
    });
  });

  describe("signedInUser", () => {
    const page = (ids: string[]) => ({ ok: true, json: async () => ids.map((id) => ({ id, owner: false, permissions: "0" })) });
    const user = { ok: true, json: async () => ({ id: "test-user" }) };

    it("reads every page of the user's guilds", async () => {
      const full = Array.from({ length: 200 }, (_, i) => `g${String(i).padStart(3, "0")}`);
      mockFetch.mockResolvedValueOnce(page(full)).mockResolvedValueOnce(page(["g200"])).mockResolvedValueOnce(user);

      const signedIn = await signedInUser("token-a");

      expect(typeof signedIn !== "string" && signedIn.guilds).toHaveLength(201);
      expect(mockFetch.mock.calls[0]![0]).toBe("https://discord.com/api/v10/users/@me/guilds?limit=200&after=0");
      expect(mockFetch.mock.calls[1]![0]).toBe("https://discord.com/api/v10/users/@me/guilds?limit=200&after=g199");
    });

    it("reuses a lookup for a minute, and forgets a revoked token", async () => {
      mockFetch.mockResolvedValueOnce(page(["g"])).mockResolvedValueOnce(user);
      await signedInUser("token-b");
      await signedInUser("token-b");
      expect(mockFetch).toHaveBeenCalledTimes(2);

      forgetSignIn("token-b");
      mockFetch.mockResolvedValueOnce(page(["g"])).mockResolvedValueOnce(user);
      await signedInUser("token-b");
      expect(mockFetch).toHaveBeenCalledTimes(4);
    });

    it("looks again once a lookup has expired, and drops expired lookups", async () => {
      const start = Temporal.Instant.from("2026-11-28T12:00:00Z");
      const clock = vi.spyOn(Temporal.Now, "instant").mockReturnValue(start);
      mockFetch.mockResolvedValueOnce(page(["g"])).mockResolvedValueOnce(user);
      await signedInUser("token-c");

      clock.mockReturnValue(start.add({ minutes: 2 }));
      mockFetch
        .mockResolvedValueOnce(page(["g"]))
        .mockResolvedValueOnce(user)
        .mockResolvedValueOnce(page(["g"]))
        .mockResolvedValueOnce(user);
      await signedInUser("token-d");
      await signedInUser("token-c");

      expect(mockFetch).toHaveBeenCalledTimes(6);
      clock.mockRestore();
    });
  });

  describe("validateAuth", () => {
    let mockHttpRequest: HttpRequest;
    let mockInvocationContext: InvocationContext;

    beforeEach(() => {
      mockInvocationContext = createMockInvocationContext();
    });

    it("should return 401 if Authorization header is missing", async () => {
      mockHttpRequest = createMockHttpRequest({}, {});

      const result = await validateAuth(mockHttpRequest, mockInvocationContext);

      expect(result).toEqual({
        status: 401,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("Authorization token is missing"),
      });
    });

    it("should return 401 if token is invalid", async () => {
      mockHttpRequest = createMockHttpRequest({ Authorization: "Bearer " }, {});

      const result = await validateAuth(mockHttpRequest, mockInvocationContext);

      expect(result).toEqual({
        status: 401,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("No auth token"),
      });
    });

    it("should return 401 if token validation fails", async () => {
      mockHttpRequest = createMockHttpRequest(
        { Authorization: "Bearer test-token" },
        {},
      );

      mockFetch.mockRejectedValue(new Error("Invalid token"));

      const result = await validateAuth(mockHttpRequest, mockInvocationContext);

      expect(result).toEqual({
        status: 401,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("Invalid token"),
      });
    });

    it("should return 400 if user response is not ok", async () => {
      mockHttpRequest = createMockHttpRequest(
        { Authorization: "Bearer test-token" },
        {},
      );

      mockFetch.mockResolvedValue({
        ok: false,
        statusText: "Unauthorized",
      });

      const result = await validateAuth(mockHttpRequest, mockInvocationContext);

      expect(result).toEqual({
        status: 400,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("Invalid Token"),
      });
    });

    it("should return token if token is valid", async () => {
      mockHttpRequest = createMockHttpRequest(
        { Authorization: "Bearer test-token" },
        {},
      );

      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({ id: "test-user" }),
      });

      const result = await validateAuth(mockHttpRequest, mockInvocationContext);

      expect(isValidationSuccess(result)).toBe(true);
      expect(result).toEqual({ token: "test-token" });
    });
  });

  describe("isErrorResponse", () => {
    it("should return true for an error response", () => {
      const response: HttpResponseInit = {
        status: 400,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("Error"),
      };

      expect(isErrorResponse(response)).toBe(true);
    });

    it("should return false for a valid response", () => {
      const response: AuthResult = {
        userId: "test-user",
        guildId: "test-guild",
        canManageGuild: false,
      };

      expect(isErrorResponse(response)).toBe(false);
    });
  });
});
