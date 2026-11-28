import { vi } from "vitest";
import { emptyStats, type PlayerStats, type PlayerStatsStorage } from "../../src/util/playerStatsStorage.ts";

/** Player stats kept in memory, with the same once-per-change rule as the table-backed storage. */
export interface MemoryStats {
  /** The rows, by "period|userId". */
  rows: Map<string, PlayerStats>;
  /** The storage to hand to the code under test. */
  storage: PlayerStatsStorage;
}

/**
 * Creates player stats storage that keeps its rows in memory.
 *
 * @returns The rows and the storage.
 */
export function memoryStats(): MemoryStats {
  const rows = new Map<string, PlayerStats>();
  const applied = new Map<string, Set<string>>();
  const current = (period: string, userId: string): PlayerStats => rows.get(`${period}|${userId}`) ?? emptyStats(userId, period);

  const storage = {
    get: vi.fn(async (_guild: string, period: string, userId: string) => current(period, userId)),
    update: vi.fn(
      async (_guild: string, period: string, userId: string, change: (stats: PlayerStats) => PlayerStats, changeId?: string) => {
        const key = `${period}|${userId}`;
        const seen = applied.get(key) ?? new Set<string>();
        if (changeId !== undefined && seen.has(changeId)) return { stats: current(period, userId), changed: false };
        const after = change(current(period, userId));
        rows.set(key, after);
        if (changeId !== undefined) applied.set(key, seen.add(changeId));
        return { stats: after, changed: true };
      },
    ),
    listPlayer: vi.fn(async (_guild: string, userId: string) => [...rows.values()].filter((row) => row.userId === userId)),
    remove: vi.fn(async (_guild: string, row: PlayerStats) => {
      rows.delete(`${row.period}|${row.userId}`);
    }),
  };
  return { rows, storage: storage as unknown as PlayerStatsStorage };
}
