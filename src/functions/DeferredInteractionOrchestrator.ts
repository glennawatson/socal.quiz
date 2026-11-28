import type { InvocationContext } from "@azure/functions";
import * as df from "durable-functions";
import type { ActivityHandler, OrchestrationContext, OrchestrationHandler } from "durable-functions";
import { type APIInteraction, Routes } from "discord-api-types/v10";
import { Config } from "../util/config.ts";
import { toFollowUp } from "../handlers/deferredInteractions.ts";

/**
 * Finishes an interaction that was answered with a deferred reply. Azure Functions stops work once the
 * HTTP reply is sent, so the slow part runs here, in a durable activity, and the result is sent by editing
 * the original reply through Discord's webhook REST endpoint.
 *
 * @param context - The durable orchestration context.
 * @yields Control back to the durable framework while the activity runs.
 */
export const DeferredInteractionOrchestrator: OrchestrationHandler = function* (context: OrchestrationContext) {
  const interaction: APIInteraction = context.df.getInput();
  yield context.df.callActivity("RunDeferredInteraction", interaction);
};

/**
 * Runs the command and edits the deferred reply with its result.
 *
 * @param interaction - The interaction to finish.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves when the reply has been edited.
 */
export const RunDeferredInteraction: ActivityHandler = async (
  interaction: APIInteraction,
  context: InvocationContext,
): Promise<void> => {
  await Config.initialize(df.getClient(context));
  const response = await Config.discordBotService.handleInteraction(interaction);

  // The interaction token authorises this call, so it is sent without the bot token.
  await Config.rest.patch(Routes.webhookMessage(interaction.application_id, interaction.token, "@original"), {
    body: toFollowUp(response),
    auth: false,
  });
};

df.app.orchestration("DeferredInteractionOrchestrator", DeferredInteractionOrchestrator);
// getClient only works when the Durable client input is registered on the function.
df.app.activity("RunDeferredInteraction", { handler: RunDeferredInteraction, extraInputs: [df.input.durableClient()] });
