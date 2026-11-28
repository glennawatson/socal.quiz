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
  let table: Record<
    "createTable" | "getEntity" | "createEntity" | "updateEntity" | "listEntities" | "deleteEntity",
    ReturnType<typeof vi.fn>
  >;
  let storage: PlayerStatsStorage;
  const saved = process.env.AZURE_STORAGE_CONNECTION_STRING;

  beforeEach(() => {
    vi.clearAllMocks();
    table = {
      createTable: vi.fn(),
      getEntity: vi.fn(),
      createEntity: vi.fn(),
      updateEntity: vi.fn(),
      listEntities: vi.fn(),
      deleteEntity: vi.fn(),
    };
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

  it("creates a new player's row with the achievements as JSON, and reads it back", async () => {
    table.getEntity.mockRejectedValueOnce(new RestError("missing", { statusCode: 404 }));
    const result = await storage.update("g", "all", "u", () => stats("u", 50));
    expect(result).toEqual({ stats: stats("u", 50), changed: true });

    const [entity] = table.createEntity.mock.calls[0] as [Record<string, unknown>];
    expect(entity).toMatchObject({ partitionKey: "g", rowKey: "all|u", points: 50 });
    expect(entity).not.toHaveProperty("achievements");

    table.getEntity.mockResolvedValueOnce(entity);
    expect(await storage.get("g", "all", "u")).toEqual(stats("u", 50));
    expect(table.getEntity).toHaveBeenCalledWith("g", "all|u");
  });

  it("updates an existing row only if it has not changed since it was read", async () => {
    table.getEntity.mockResolvedValueOnce({ ...stats("u", 10), etag: 'W/"1"' });
    await storage.update("g", "all", "u", (before) => ({ ...before, points: before.points + 5 }));
    expect(table.updateEntity).toHaveBeenCalledWith(expect.objectContaining({ points: 15 }), "Replace", { etag: 'W/"1"' });
  });

  it("reads the row again and redoes the change when another write got there first", async () => {
    table.getEntity
      .mockResolvedValueOnce({ ...stats("u", 10), etag: 'W/"1"' })
      .mockResolvedValueOnce({ ...stats("u", 30), etag: 'W/"2"' });
    table.updateEntity.mockRejectedValueOnce(new RestError("changed", { statusCode: 412 }));

    const { stats: after } = await storage.update("g", "all", "u", (before) => ({ ...before, points: before.points + 5 }));

    expect(after.points).toBe(35);
    expect(table.updateEntity).toHaveBeenLastCalledWith(expect.objectContaining({ points: 35 }), "Replace", { etag: 'W/"2"' });
  });

  it("gives up after repeated conflicts, and passes other errors on at once", async () => {
    table.getEntity.mockRejectedValue(new RestError("missing", { statusCode: 404 }));
    table.createEntity.mockRejectedValue(new RestError("exists", { statusCode: 409 }));
    await expect(storage.update("g", "all", "u", () => stats("u", 1))).rejects.toThrow("exists");
    expect(table.createEntity).toHaveBeenCalledTimes(5);

    table.createEntity.mockReset().mockRejectedValue(new Error("offline"));
    await expect(storage.update("g", "all", "u", () => stats("u", 1))).rejects.toThrow("offline");
    expect(table.createEntity).toHaveBeenCalledTimes(1);
  });

  it("applies a change with an ID once per row, remembering the most recent changes", async () => {
    table.getEntity.mockRejectedValueOnce(new RestError("missing", { statusCode: 404 }));
    await storage.update("g", "all", "u", () => stats("u", 50), "game-1");
    const created = table.createEntity.mock.calls[0]![0] as Record<string, unknown>;
    expect(created["appliedJson0"]).toBe(JSON.stringify(["game-1"]));

    // Running the same game step again finds its ID and leaves the totals alone.
    table.getEntity.mockResolvedValueOnce({ ...created, etag: 'W/"1"' });
    const again = await storage.update("g", "all", "u", (before) => ({ ...before, points: 999 }), "game-1");
    expect(again).toEqual({ stats: stats("u", 50), changed: false });
    expect(table.updateEntity).not.toHaveBeenCalled();

    const many = Array.from({ length: 50 }, (_, i) => `old-${i}`);
    table.getEntity.mockResolvedValueOnce({ ...stats("u", 1), appliedJson0: JSON.stringify(many), appliedJsonParts: 1, etag: "e" });
    await storage.update("g", "all", "u", (before) => before, "new");
    const kept = JSON.parse((table.updateEntity.mock.calls[0]![0] as Record<string, string>)["appliedJson0"]!) as string[];
    expect(kept).toHaveLength(50);
    expect(kept.at(-1)).toBe("new");
    expect(kept[0]).toBe("old-1");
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
