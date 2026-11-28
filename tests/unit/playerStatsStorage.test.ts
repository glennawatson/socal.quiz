import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RestError, TableClient } from "@azure/data-tables";
import { applyStatsChange, emptyStats, type PlayerStats, PlayerStatsStorage } from "../../src/util/playerStatsStorage.ts";

vi.mock("@azure/data-tables", async () => {
  const actual = await vi.importActual<typeof import("@azure/data-tables")>("@azure/data-tables");
  return { ...actual, TableClient: { fromConnectionString: vi.fn() } };
});

/** Lists entities the way TableClient does: as an async iterable. */
async function* listOf<T>(rows: T[]): AsyncGenerator<T> {
  yield* rows;
}

const stats = (userId: string, points: number, wins = 0): PlayerStats => ({
  ...emptyStats(userId, "all"),
  points,
  wins,
  games: 2,
  achievements: ["first-win"],
});

describe("PlayerStatsStorage", () => {
  let table: Record<"createTable" | "getEntity" | "upsertEntity" | "listEntities" | "deleteEntity", ReturnType<typeof vi.fn>>;
  let storage: PlayerStatsStorage;
  const saved = process.env.AZURE_STORAGE_CONNECTION_STRING;

  beforeEach(() => {
    vi.clearAllMocks();
    table = { createTable: vi.fn(), getEntity: vi.fn(), upsertEntity: vi.fn(), listEntities: vi.fn(), deleteEntity: vi.fn() };
    storage = new PlayerStatsStorage(undefined, table as never);
  });

  afterEach(() => {
    if (saved === undefined) delete process.env.AZURE_STORAGE_CONNECTION_STRING;
    else process.env.AZURE_STORAGE_CONNECTION_STRING = saved;
  });

  it("opens its table from a connection string, the environment, or not at all", () => {
    new PlayerStatsStorage("conn");
    expect(TableClient.fromConnectionString).toHaveBeenCalledWith("conn", "QuizPlayerStats");

    process.env.AZURE_STORAGE_CONNECTION_STRING = "env-conn";
    new PlayerStatsStorage();
    expect(TableClient.fromConnectionString).toHaveBeenCalledWith("env-conn", "QuizPlayerStats");

    delete process.env.AZURE_STORAGE_CONNECTION_STRING;
    expect(() => new PlayerStatsStorage()).toThrow("Invalid connection string");
  });

  it("creates its table", async () => {
    await storage.initialize();
    expect(table.createTable).toHaveBeenCalled();
  });

  it("saves totals with the achievements as JSON and reads them back", async () => {
    await storage.save("g", stats("u", 50));
    const [entity, mode] = table.upsertEntity.mock.calls[0] as [Record<string, unknown>, string];
    expect(mode).toBe("Replace");
    expect(entity).toMatchObject({ partitionKey: "g", rowKey: "all|u", points: 50 });
    expect(entity).not.toHaveProperty("achievements");

    table.getEntity.mockResolvedValueOnce(entity);
    expect(await storage.get("g", "all", "u")).toEqual(stats("u", 50));
    expect(table.getEntity).toHaveBeenCalledWith("g", "all|u");
  });

  it("reads a row saved without achievements as having none", async () => {
    const { achievements: _none, ...columns } = stats("u", 5);
    table.getEntity.mockResolvedValueOnce(columns);
    expect((await storage.get("g", "all", "u")).achievements).toEqual([]);
  });

  it("returns zeroes for a player with no row, and passes on other errors", async () => {
    table.getEntity.mockRejectedValueOnce(new RestError("missing", { statusCode: 404 }));
    expect(await storage.get("g", "m:2026-11", "new")).toEqual(emptyStats("new", "m:2026-11"));

    table.getEntity.mockRejectedValueOnce(new RestError("busy", { statusCode: 503 }));
    await expect(storage.get("g", "all", "u")).rejects.toThrow("busy");
    table.getEntity.mockRejectedValueOnce(new Error("offline"));
    await expect(storage.get("g", "all", "u")).rejects.toThrow("offline");
  });

  it("ranks the leaderboard by points, then wins, up to the limit", async () => {
    const rows = [stats("low", 10), stats("tied-fewer-wins", 30, 1), stats("top", 90), stats("tied-more-wins", 30, 2)];
    table.listEntities.mockReturnValue(listOf(rows.map(({ achievements: _a, ...row }) => row)));

    const board = await storage.leaderboard("g", "all", 3);

    expect(board.map((row) => row.userId)).toEqual(["top", "tied-more-wins", "tied-fewer-wins"]);
    const filter = (table.listEntities.mock.calls[0]![0] as { queryOptions: { filter: string } }).queryOptions.filter;
    expect(filter).toBe("PartitionKey eq 'g' and period eq 'all'");
  });

  it("lists a player's totals in every period, and deletes one", async () => {
    table.listEntities.mockReturnValue(listOf([{ ...stats("u", 5), period: "m:2026-11" }]));

    const rows = await storage.listPlayer("g", "u");
    expect(rows.map((r) => r.period)).toEqual(["m:2026-11"]);
    const filter = (table.listEntities.mock.calls[0]![0] as { queryOptions: { filter: string } }).queryOptions.filter;
    expect(filter).toBe("PartitionKey eq 'g' and userId eq 'u'");

    await storage.remove("g", rows[0]!);
    expect(table.deleteEntity).toHaveBeenCalledWith("g", "m:2026-11|u");
  });

  it("adds or takes away a change, keeping counts at zero or more", () => {
    const change = { points: 100, games: 1, wins: 1, podiums: 1, correct: 4, answered: 5, perfectRounds: 1 };
    const added = applyStatsChange(emptyStats("u", "all"), change, 1);
    expect(added).toMatchObject({ points: 100, games: 1, wins: 1, podiums: 1, correct: 4, answered: 5, perfectRounds: 1 });

    const taken = applyStatsChange({ ...emptyStats("u", "all"), points: 50 }, change, -1);
    expect(taken).toMatchObject({ points: -50, games: 0, wins: 0, podiums: 0, correct: 0, answered: 0, perfectRounds: 0 });
  });

  it("returns ten players by default", async () => {
    table.listEntities.mockReturnValue(listOf(Array.from({ length: 12 }, (_, i) => stats(`u${i}`, i))));
    expect(await storage.leaderboard("g", "all")).toHaveLength(10);
  });
});
