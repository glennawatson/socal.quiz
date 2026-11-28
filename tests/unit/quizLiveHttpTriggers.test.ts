import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HttpRequest, InvocationContext } from "@azure/functions";
import { Routes } from "discord-api-types/v10";

const manager = {
  getLiveStatus: vi.fn(),
  nextQuizQuestion: vi.fn(),
  skipRound: vi.fn(),
  extendTime: vi.fn(),
  pauseQuiz: vi.fn(),
  resumeQuiz: vi.fn(),
  stopQuiz: vi.fn(),
  startQuiz: vi.fn(),
};

vi.mock("durable-functions", () => ({ getClient: vi.fn(), input: { durableClient: vi.fn() } }));
vi.mock("@azure/functions", () => ({ app: { http: vi.fn() } }));
vi.mock("../../src/handlers/durableQuizManager.ts", () => ({ DurableQuizManager: vi.fn(function () { return manager; }) }));
vi.mock("../../src/util/authHelper.ts", () => ({
  validateAuthAndQuizMasterAccess: vi.fn(async () => ({ guildId: "g", userId: "u", canManageGuild: false })),
  isErrorResponse: (value: { status?: number }) => value.status !== undefined,
}));
vi.mock("../../src/util/memberNames.ts", () => ({
  memberNames: vi.fn(async (_rest: unknown, _guild: string, ids: Iterable<string>) =>
    Object.fromEntries([...ids].map((id) => [id, `Name ${id}`])),
  ),
}));
vi.mock("../../src/util/config.ts", () => ({
  Config: {
    initialize: vi.fn(),
    rest: { get: vi.fn() },
    gameHistoryStorage: { list: vi.fn() },
    playerStatsStorage: { leaderboard: vi.fn() },
  },
}));

import {
  controlLiveQuizHandler,
  getGameHistoryHandler,
  getGuildChannelsHandler,
  getLeaderboardHandler,
  getLiveQuizHandler,
  startLiveQuizHandler,
} from "../../src/functions/quizLiveHttpTriggers.ts";
import { Config } from "../../src/util/config.ts";
import * as authHelper from "../../src/util/authHelper.ts";

const request = (query: Record<string, string> = {}, body?: unknown): HttpRequest =>
  ({
    query: { get: (key: string) => query[key] ?? null },
    json: async () => {
      if (body === undefined) throw new SyntaxError("no body");
      return body;
    },
  }) as unknown as HttpRequest;

const context = { error: vi.fn() } as unknown as InvocationContext;
const parse = (body: unknown) => JSON.parse(String(body));

describe("quizLiveHttpTriggers", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ["getLiveQuiz", getLiveQuizHandler],
    ["controlLiveQuiz", controlLiveQuizHandler],
    ["startLiveQuiz", startLiveQuizHandler],
    ["getGuildChannels", getGuildChannelsHandler],
    ["getGameHistory", getGameHistoryHandler],
    ["getLeaderboard", getLeaderboardHandler],
  ] as const)("refuses %s to anyone who is not a signed-in quizmaster", async (_name, handler) => {
    vi.mocked(authHelper.validateAuthAndQuizMasterAccess).mockResolvedValueOnce({ status: 403 });
    const response = await handler(request({ channelId: "c" }, { channelId: "c", action: "stop", bankName: "B" }), context);
    expect(response.status).toBe(403);
    expect(manager.stopQuiz).not.toHaveBeenCalled();
    expect(manager.startQuiz).not.toHaveBeenCalled();
  });

  it("returns the live quiz with leader names and without the 50:50 picks, or null when none is running", async () => {
    manager.getLiveStatus
      .mockResolvedValueOnce({ phase: "question", fiftyFiftyAnswerIds: ["a"], leaders: [{ userId: "u1", score: 5 }] })
      .mockResolvedValueOnce(undefined);
    expect(parse((await getLiveQuizHandler(request({ channelId: "c" }), context)).body)).toEqual({
      phase: "question",
      leaders: [{ userId: "u1", score: 5 }],
      names: { u1: "Name u1" },
    });
    expect(parse((await getLiveQuizHandler(request({ channelId: "c" }), context)).body)).toBeNull();
    expect(manager.getLiveStatus).toHaveBeenCalledWith("g", "c");
    expect((await getLiveQuizHandler(request(), context)).status).toBe(400);
  });

  it("sends each control to the channel's quiz", async () => {
    for (const action of ["next", "skipRound", "extend", "pause", "resume", "stop"]) {
      const response = await controlLiveQuizHandler(request({}, { channelId: "c", action, seconds: 20 }), context);
      expect(response.status).toBe(200);
    }
    expect(manager.nextQuizQuestion).toHaveBeenCalledWith("g", "c");
    expect(manager.skipRound).toHaveBeenCalledWith("g", "c");
    expect(manager.extendTime).toHaveBeenCalledWith("g", "c", 20);
    expect(manager.pauseQuiz).toHaveBeenCalledWith("g", "c");
    expect(manager.resumeQuiz).toHaveBeenCalledWith("g", "c");
    expect(manager.stopQuiz).toHaveBeenCalledWith("g", "c");
  });

  it("rejects an unknown control or a bad body", async () => {
    expect((await controlLiveQuizHandler(request({}, { channelId: "c", action: "explode" }), context)).status).toBe(400);
    expect((await controlLiveQuizHandler(request(), context)).status).toBe(400);
  });

  it("starts a quiz from the web and reports the bot's message", async () => {
    manager.startQuiz.mockResolvedValueOnce({ type: 4, data: { content: "Quiz started with 1 round and 5 questions in automatic mode." } });
    const response = await startLiveQuizHandler(
      request({}, { channelId: "c", bankName: "B", count: 5, tag: "music", shuffle: true, advanceMode: "bogus" }),
      context,
    );

    expect(response.status).toBe(200);
    expect(manager.startQuiz).toHaveBeenCalledWith({
      guildId: "g",
      channelId: "c",
      bankName: "B",
      advanceMode: undefined,
      questionSelection: undefined,
      round: undefined,
      randomCount: 5,
      tag: "music",
      shuffle: true,
    });
  });

  it("returns 400 with the reason when the quiz cannot start", async () => {
    manager.startQuiz.mockResolvedValueOnce({ type: 4, data: { content: 'No questions in B are tagged "x".' } });
    const response = await startLiveQuizHandler(request({}, { channelId: "c", bankName: "B" }), context);
    expect(response.status).toBe(400);
    expect(parse(response.body)).toBe('No questions in B are tagged "x".');
  });

  it("lists text channels, then voice and stage channels whose chat can host a quiz", async () => {
    vi.mocked(Config.rest.get).mockResolvedValueOnce([
      { id: "2", type: 0, name: "quiz", position: 2 },
      { id: "v", type: 2, name: "Game night", position: 0 },
      { id: "cat", type: 4, name: "Category", position: 0 },
      { id: "s", type: 13, name: "Stage", position: 1 },
      { id: "1", type: 5, name: "news", position: 1 },
    ]);
    const response = await getGuildChannelsHandler(request(), context);
    expect(Config.rest.get).toHaveBeenCalledWith(Routes.guildChannels("g"));
    expect(parse(response.body)).toEqual([
      { id: "1", name: "news", position: 1, voice: false },
      { id: "2", name: "quiz", position: 2, voice: false },
      { id: "v", name: "Game night", position: 0, voice: true },
      { id: "s", name: "Stage", position: 1, voice: true },
    ]);
  });

  it("returns the game history and leaderboard with player names", async () => {
    vi.mocked(Config.gameHistoryStorage.list).mockResolvedValueOnce([{ gameId: "x", winners: ["w"], scores: { w: 3, l: 1 } }] as never);
    vi.mocked(Config.playerStatsStorage.leaderboard).mockResolvedValueOnce([
      { userId: "u", period: "all", points: 5, games: 1, wins: 1, podiums: 1, correct: 2, answered: 3, bestStreak: 2, perfectRounds: 0, achievements: [] },
    ]);

    expect(parse((await getGameHistoryHandler(request(), context)).body)).toEqual({
      games: [{ gameId: "x", winners: ["w"], scores: { w: 3, l: 1 } }],
      names: { w: "Name w", l: "Name l" },
    });
    const board = parse((await getLeaderboardHandler(request({ period: "all" }), context)).body);
    expect(board).toEqual({
      entries: [{ userId: "u", points: 5, games: 1, wins: 1, correct: 2, answered: 3 }],
      names: { u: "Name u" },
    });
    expect(Config.playerStatsStorage.leaderboard).toHaveBeenCalledWith("g", "all", 25);
  });

  it("returns 500 when storage fails", async () => {
    vi.mocked(Config.gameHistoryStorage.list).mockRejectedValueOnce(new Error("down"));
    expect((await getGameHistoryHandler(request(), context)).status).toBe(500);
  });
});
