import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TableClient } from "@azure/data-tables";
import { GameHistoryStorage } from "../../src/util/gameHistoryStorage.ts";
import type { GameRecord } from "../../shared/history.interfaces.ts";

vi.mock("@azure/data-tables", async () => {
  const actual = await vi.importActual<typeof import("@azure/data-tables")>("@azure/data-tables");
  return { ...actual, TableClient: { fromConnectionString: vi.fn() } };
});

/** Lists entities the way TableClient does: as an async iterable. */
async function* listOf<T>(rows: T[]): AsyncGenerator<T> {
  yield* rows;
}

const game = (gameId: string, endedAt = "2026-11-28T20:00:00Z"): GameRecord => ({
  gameId,
  guildId: "g",
  bankName: "Movies",
  channelId: "c",
  startedAt: "2026-11-28T19:30:00Z",
  endedAt,
  playerCount: 2,
  winners: ["w"],
  scores: { w: 300, l: 100 },
  questionStats: [{ questionId: "q", question: "Q?", roundIndex: 0, answered: 2, correct: 1 }],
});

describe("GameHistoryStorage", () => {
  let table: Record<"createTable" | "upsertEntity" | "listEntities" | "deleteEntity", ReturnType<typeof vi.fn>>;
  let storage: GameHistoryStorage;
  const saved = process.env.AZURE_STORAGE_CONNECTION_STRING;

  beforeEach(() => {
    vi.clearAllMocks();
    table = { createTable: vi.fn(), upsertEntity: vi.fn(), listEntities: vi.fn(), deleteEntity: vi.fn() };
    storage = new GameHistoryStorage(undefined, table as never);
  });

  afterEach(() => {
    if (saved === undefined) delete process.env.AZURE_STORAGE_CONNECTION_STRING;
    else process.env.AZURE_STORAGE_CONNECTION_STRING = saved;
  });

  it("opens its table from a connection string, the environment, or not at all", () => {
    new GameHistoryStorage("conn");
    expect(TableClient.fromConnectionString).toHaveBeenCalledWith("conn", "QuizGames");

    process.env.AZURE_STORAGE_CONNECTION_STRING = "env-conn";
    new GameHistoryStorage();
    expect(TableClient.fromConnectionString).toHaveBeenCalledWith("env-conn", "QuizGames");

    delete process.env.AZURE_STORAGE_CONNECTION_STRING;
    expect(() => new GameHistoryStorage()).toThrow("Invalid connection string");
  });

  it("creates its table", async () => {
    await storage.initialize();
    expect(table.createTable).toHaveBeenCalled();
  });

  it("keys games so a later game sorts first, and reads them back", async () => {
    await storage.add(game("early", "2026-11-01T00:00:00Z"));
    await storage.add(game("late", "2026-11-28T00:00:00Z"));
    const [early, late] = table.upsertEntity.mock.calls.map(([entity]) => entity as Record<string, unknown> & { rowKey: string });

    expect(early!.partitionKey).toBe("g");
    expect(early!.rowKey).toMatch(/^\d{13}-early$/);
    expect(late!.rowKey < early!.rowKey).toBe(true);
    expect(table.upsertEntity.mock.calls[0]![1]).toBe("Replace");

    table.listEntities.mockReturnValue(listOf([late, early]));
    expect(await storage.list("g")).toEqual([game("late", "2026-11-28T00:00:00Z"), game("early", "2026-11-01T00:00:00Z")]);
    const filter = (table.listEntities.mock.calls[0]![0] as { queryOptions: { filter: string } }).queryOptions.filter;
    expect(filter).toBe("PartitionKey eq 'g'");
  });

  it("reads rows saved without lists as empty, and stops at the limit", async () => {
    const bare = { gameId: "x", bankName: "B", channelId: "c", startedAt: "s", endedAt: "e", playerCount: 0 };
    table.listEntities.mockReturnValue(listOf([bare, { ...bare, gameId: "y" }, { ...bare, gameId: "z" }]));

    const games = await storage.list("g", 2);

    expect(games.map((g) => g.gameId)).toEqual(["x", "y"]);
    expect(games[0]).toMatchObject({ winners: [], scores: {}, questionStats: [] });
  });

  it("keeps what each game added to players, and removes a game by its key", async () => {
    const changes = { w: { points: 300, games: 1, wins: 1, podiums: 1, correct: 3, answered: 3, perfectRounds: 0 } };
    await storage.add({ ...game("g1"), statsChanges: changes });
    const entity = table.upsertEntity.mock.calls[0]![0] as { rowKey: string };
    table.listEntities.mockReturnValue(listOf([entity]));
    expect((await storage.list("g"))[0]!.statsChanges).toEqual(changes);

    await storage.remove(game("g1"));
    expect(table.deleteEntity).toHaveBeenCalledWith("g", entity.rowKey);
  });

  it("returns twenty games by default", async () => {
    const bare = { gameId: "x", bankName: "B", channelId: "c", startedAt: "s", endedAt: "e", playerCount: 0 };
    table.listEntities.mockReturnValue(listOf(Array.from({ length: 25 }, () => bare)));
    expect(await storage.list("g")).toHaveLength(20);
  });
});
