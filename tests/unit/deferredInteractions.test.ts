import { beforeEach, describe, expect, it, vi } from "vitest";
import { InteractionResponseType, InteractionType, MessageFlags, Routes } from "discord-api-types/v10";

vi.mock("durable-functions", () => ({
  app: { orchestration: vi.fn(), activity: vi.fn() },
  getClient: vi.fn(),
}));

vi.mock("../../src/util/config.ts", () => ({
  Config: {
    initialize: vi.fn(),
    rest: { patch: vi.fn() },
    discordBotService: { handleInteraction: vi.fn() },
  },
}));

import { deferredReply, shouldDefer, toFollowUp } from "../../src/handlers/deferredInteractions.ts";
import {
  DeferredInteractionOrchestrator,
  RunDeferredInteraction,
} from "../../src/functions/DeferredInteractionOrchestrator.ts";
import { Config } from "../../src/util/config.ts";
import { createEphemeralResponse } from "../../src/util/interactionHelpers.ts";

const command = (name: string, type = InteractionType.ApplicationCommand) =>
  ({ type, application_id: "app", token: "tok", data: { name } }) as never;

describe("deferredInteractions", () => {
  beforeEach(() => vi.clearAllMocks());

  it("defers only slow chat commands", () => {
    expect(shouldDefer(command("start_quiz"))).toBe(true);
    expect(shouldDefer(command("delete_question_bank"))).toBe(true);
    expect(shouldDefer(command("next_question"))).toBe(false);
    expect(shouldDefer(command("start_quiz", InteractionType.ApplicationCommandAutocomplete))).toBe(false);
  });

  it("replies with an ephemeral deferred message", () => {
    expect(deferredReply()).toEqual({
      type: InteractionResponseType.DeferredChannelMessageWithSource,
      data: { flags: MessageFlags.Ephemeral },
    });
  });

  it("turns a message reply into an edit without its flags", () => {
    expect(toFollowUp(createEphemeralResponse("Quiz started"))).toEqual({
      content: "Quiz started",
      embeds: undefined,
      components: undefined,
      allowed_mentions: { parse: [] },
    });
    expect(toFollowUp({ type: InteractionResponseType.Pong })).toEqual({ content: "Done." });
  });

  it("orchestrates a single activity with the interaction", () => {
    const interaction = command("start_quiz");
    const context = {
      df: { getInput: () => interaction, callActivity: vi.fn((name: string, input: unknown) => ({ name, input })) },
    };

    const gen = DeferredInteractionOrchestrator(context as never);

    expect(gen.next().value).toEqual({ name: "RunDeferredInteraction", input: interaction });
    expect(gen.next().done).toBe(true);
  });

  it("runs the command and edits the original reply with the interaction token", async () => {
    vi.mocked(Config.discordBotService.handleInteraction).mockResolvedValue(createEphemeralResponse("Quiz started"));

    await RunDeferredInteraction(command("start_quiz"), {} as never);

    expect(Config.initialize).toHaveBeenCalled();
    expect(Config.rest.patch).toHaveBeenCalledWith(Routes.webhookMessage("app", "tok", "@original"), {
      body: expect.objectContaining({ content: "Quiz started" }),
      auth: false,
    });
  });
});
