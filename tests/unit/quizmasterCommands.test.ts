import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApplicationCommandOptionType } from "discord-api-types/v10";
import { SkipRoundCommand } from "../../src/handlers/actions/skipRoundCommand.ts";
import { SetQuizMasterRoleCommand } from "../../src/handlers/actions/setQuizMasterRoleCommand.ts";
import {
  createEphemeralResponse,
  generateErrorResponse,
  generateOptionMissingErrorResponse,
  getIntegerOptionValue,
  getRoleOptionValue,
} from "../../src/util/interactionHelpers.ts";

/** Builds a slash command interaction; pass `null` for an interaction outside a guild. */
const interaction = (options: unknown[] = [], guildId: string | null = "guild") =>
  ({
    guild_id: guildId ?? undefined,
    channel: { id: "channel" },
    data: { name: "command", options },
  }) as never;

describe("SkipRoundCommand", () => {
  let quizManager: { skipRound: ReturnType<typeof vi.fn> };
  let command: SkipRoundCommand;

  beforeEach(() => {
    quizManager = { skipRound: vi.fn().mockResolvedValue(null) };
    command = new SkipRoundCommand({ getQuizManager: vi.fn().mockResolvedValue(quizManager) } as never);
  });

  it("is registered as skip_round", () => {
    expect(command.data().name).toBe("skip_round");
  });

  it("skips the round in the channel", async () => {
    const response = await command.execute(interaction());

    expect(quizManager.skipRound).toHaveBeenCalledWith("guild", "channel");
    expect(response).toEqual(createEphemeralResponse("Skipping the rest of this round."));
  });

  it("needs a guild", async () => {
    expect(await command.execute(interaction([], null))).toEqual(generateOptionMissingErrorResponse("guild id"));
  });

  it("reports errors", async () => {
    quizManager.skipRound.mockRejectedValue(new Error("boom"));
    expect(await command.execute(interaction())).toEqual(generateErrorResponse(new Error("boom")));
  });
});

describe("SetQuizMasterRoleCommand", () => {
  let configStorage: { getConfig: ReturnType<typeof vi.fn>; upsertConfig: ReturnType<typeof vi.fn> };
  let command: SetQuizMasterRoleCommand;
  const roleOption = { name: "role", type: ApplicationCommandOptionType.Role, value: "role-1" };

  beforeEach(() => {
    configStorage = {
      getConfig: vi.fn().mockResolvedValue({ guildId: "guild", scope: "default", summaryDurationMs: 2000 }),
      upsertConfig: vi.fn().mockResolvedValue(null),
    };
    command = new SetQuizMasterRoleCommand(configStorage as never);
  });

  it("asks Discord for a role picker and is limited to server managers by default", () => {
    const json = command.data().toJSON();
    expect(json.name).toBe("set_quizmaster_role");
    expect(json.options?.[0]).toEqual(expect.objectContaining({ name: "role", type: ApplicationCommandOptionType.Role }));
    expect(json.default_member_permissions).toBe((1n << 5n).toString());
  });

  it("saves the Discord role and keeps the other settings", async () => {
    const response = await command.execute(interaction([roleOption]));

    expect(configStorage.upsertConfig).toHaveBeenCalledWith({
      guildId: "guild",
      scope: "default",
      summaryDurationMs: 2000,
      quizMasterRoleId: "role-1",
    });
    expect(response).toEqual(
      createEphemeralResponse(
        "Members of <@&role-1> can now run quizzes and edit questions, here and in the web editor.",
      ),
    );
  });

  it("needs a guild and a role", async () => {
    expect(await command.execute(interaction([roleOption], null))).toEqual(
      generateOptionMissingErrorResponse("guild id"),
    );
    expect(await command.execute(interaction([]))).toEqual(generateOptionMissingErrorResponse("role"));
  });

  it("reports storage errors", async () => {
    configStorage.upsertConfig.mockRejectedValue(new Error("down"));
    expect(await command.execute(interaction([roleOption]))).toEqual(generateErrorResponse(new Error("down")));
  });
});

describe("option helpers", () => {
  const options = [
    { name: "round", type: ApplicationCommandOptionType.Integer, value: 3 },
    { name: "role", type: ApplicationCommandOptionType.Role, value: "r" },
    { name: "text", type: ApplicationCommandOptionType.String, value: "t" },
  ] as never[];

  it("reads integer and role options by name and type", () => {
    expect(getIntegerOptionValue(options, "round")).toBe(3);
    expect(getRoleOptionValue(options, "role")).toBe("r");
  });

  it("ignores options of a different type or that are missing", () => {
    expect(getIntegerOptionValue(options, "text")).toBeUndefined();
    expect(getRoleOptionValue(options, "round")).toBeUndefined();
    expect(getIntegerOptionValue(undefined, "round")).toBeUndefined();
    expect(getRoleOptionValue(undefined, "role")).toBeUndefined();
  });
});
