import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@azure/functions", () => ({ app: { timer: vi.fn() } }));
vi.mock("../../src/util/config.ts", () => ({
  Config: { initialize: vi.fn(), discordBotService: { syncCommands: vi.fn() } },
}));

import { app } from "@azure/functions";
import { commandSyncTimer } from "../../src/functions/commandSyncTimer.ts";
import { Config } from "../../src/util/config.ts";

/** The timer's registration, read before any test clears the mocks. */
const registration = vi.mocked(app.timer).mock.calls[0];

describe("commandSyncTimer", () => {
  const context = { log: vi.fn() } as never;

  beforeEach(() => vi.clearAllMocks());

  it("runs every ten minutes and when the app starts", () => {
    expect(registration?.[0]).toBe("commandSync");
    expect(registration?.[1]).toMatchObject({ schedule: "0 */10 * * * *", runOnStartup: true });
  });

  it("logs only when it registered the commands", async () => {
    vi.mocked(Config.discordBotService.syncCommands).mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    await commandSyncTimer({} as never, context);
    await commandSyncTimer({} as never, context);

    expect(Config.initialize).toHaveBeenCalledTimes(2);
    expect(vi.mocked((context as { log: ReturnType<typeof vi.fn> }).log)).toHaveBeenCalledTimes(1);
  });
});
