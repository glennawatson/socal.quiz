import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApplicationCommandOptionType } from "discord-api-types/v10";
import { SkipRoundCommand } from "../../src/handlers/actions/skipRoundCommand.ts";
import { SetQuizMasterRoleCommand } from "../../src/handlers/actions/setQuizMasterRoleCommand.ts";
import { ExtendTimeCommand, PauseQuizCommand, ResumeQuizCommand } from "../../src/handlers/actions/quizControlCommands.ts";
import {
  createEphemeralResponse,
  generateErrorResponse,
  generateOptionMissingErrorResponse,
  getBooleanOptionValue,
  getIntegerOptionValue,
  getRoleOptionValue,
  getUserOptionValue,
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

describe("quiz control commands", () => {
  let quizManager: Record<"extendTime" | "pauseQuiz" | "resumeQuiz" | "getLiveStatus", ReturnType<typeof vi.fn>>;
  let factory: never;

  beforeEach(() => {
    quizManager = {
      extendTime: vi.fn(),
      pauseQuiz: vi.fn(),
      resumeQuiz: vi.fn(),
      // Each control checks the phase first; extend and pause need an open question, resume a paused one.
      getLiveStatus: vi.fn().mockResolvedValue({ phase: "question" }),
    };
    factory = { getQuizManager: vi.fn().mockResolvedValue(quizManager) } as never;
  });

  it("say so instead of acting when the quiz is not at the right point", async () => {
    quizManager.getLiveStatus.mockResolvedValue({ phase: "between" });
    expect(await new PauseQuizCommand(factory).execute(interaction())).toEqual(
      createEphemeralResponse("No question is open in this channel right now."),
    );
    expect(await new ExtendTimeCommand(factory).execute(interaction())).toEqual(
      createEphemeralResponse("No question is open in this channel right now."),
    );
    expect(await new ResumeQuizCommand(factory).execute(interaction())).toEqual(
      createEphemeralResponse("The quiz here is not paused."),
    );
    quizManager.getLiveStatus.mockResolvedValue(undefined);
    expect(await new PauseQuizCommand(factory).execute(interaction())).toEqual(
      createEphemeralResponse("No question is open in this channel right now."),
    );
    expect(quizManager.pauseQuiz).not.toHaveBeenCalled();
    expect(quizManager.extendTime).not.toHaveBeenCalled();
    expect(quizManager.resumeQuiz).not.toHaveBeenCalled();
  });

  it("are registered with their names, and /extend_time takes 1 to 120 seconds", () => {
    expect(new PauseQuizCommand(factory).data().name).toBe("pause_quiz");
    expect(new ResumeQuizCommand(factory).data().name).toBe("resume_quiz");
    expect(new ExtendTimeCommand(factory).data().toJSON().options).toEqual([
      expect.objectContaining({ name: "seconds", min_value: 1, max_value: 120, required: false }),
    ]);
  });

  it("adds the seconds asked for, or 10", async () => {
    const seconds = { name: "seconds", type: ApplicationCommandOptionType.Integer, value: 30 };
    expect(await new ExtendTimeCommand(factory).execute(interaction([seconds]))).toEqual(
      createEphemeralResponse("Added 30 seconds to the question."),
    );
    expect(await new ExtendTimeCommand(factory).execute(interaction())).toEqual(
      createEphemeralResponse("Added 10 seconds to the question."),
    );
    expect(quizManager.extendTime.mock.calls).toEqual([
      ["guild", "channel", 30],
      ["guild", "channel", 10],
    ]);
  });

  it("pauses and resumes the channel's quiz", async () => {
    expect(await new PauseQuizCommand(factory).execute(interaction())).toEqual(
      createEphemeralResponse("Paused. Use /resume_quiz to carry on."),
    );
    quizManager.getLiveStatus.mockResolvedValue({ phase: "paused" });
    expect(await new ResumeQuizCommand(factory).execute(interaction())).toEqual(createEphemeralResponse("Resumed."));
    expect(quizManager.pauseQuiz).toHaveBeenCalledWith("guild", "channel");
    expect(quizManager.resumeQuiz).toHaveBeenCalledWith("guild", "channel");
  });

  it("need a guild and report errors", async () => {
    expect(await new PauseQuizCommand(factory).execute(interaction([], null))).toEqual(
      generateOptionMissingErrorResponse("guild id"),
    );
    quizManager.getLiveStatus.mockResolvedValue({ phase: "paused" });
    quizManager.resumeQuiz.mockRejectedValue(new Error("no quiz"));
    expect(await new ResumeQuizCommand(factory).execute(interaction())).toEqual(generateErrorResponse(new Error("no quiz")));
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

  it("reads boolean and user options only when they have that type", () => {
    const more = [
      { name: "shuffle", type: ApplicationCommandOptionType.Boolean, value: true },
      { name: "player", type: ApplicationCommandOptionType.User, value: "u1" },
    ] as never[];
    expect(getBooleanOptionValue(more, "shuffle")).toBe(true);
    expect(getUserOptionValue(more, "player")).toBe("u1");
    expect(getBooleanOptionValue(more, "player")).toBeUndefined();
    expect(getUserOptionValue(more, "shuffle")).toBeUndefined();
    expect(getBooleanOptionValue(undefined, "shuffle")).toBeUndefined();
    // A focused autocomplete option carries partial text, not a number.
    expect(getIntegerOptionValue([{ name: "round", type: ApplicationCommandOptionType.Integer, value: "1" }] as never[], "round")).toBeUndefined();
  });

  it("ignores options of a different type or that are missing", () => {
    expect(getIntegerOptionValue(options, "text")).toBeUndefined();
    expect(getRoleOptionValue(options, "round")).toBeUndefined();
    expect(getIntegerOptionValue(undefined, "round")).toBeUndefined();
    expect(getRoleOptionValue(undefined, "role")).toBeUndefined();
  });
});
