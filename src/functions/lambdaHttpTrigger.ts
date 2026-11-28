import { app, HttpRequest, type HttpResponseInit, InvocationContext } from "@azure/functions";
import { verify } from "discord-verify";
import { type APIInteraction, InteractionResponseType, InteractionType } from "discord-api-types/v10";

import { Config } from "../util/config.js";
import { getClient } from "durable-functions";
import * as df from "durable-functions";
import { deferredReply, shouldDefer } from "../handlers/deferredInteractions.js";

/**
 * Builds a JSON reply. Discord requires `application/json` on every interaction response, including PONG.
 *
 * @param body - The interaction response.
 * @returns The HTTP response.
 */
function json(body: unknown): HttpResponseInit {
  return {
    status: 200,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

/**
 * Handles Discord's interactions endpoint over plain HTTPS (no gateway WebSocket): checks the Ed25519
 * signature, answers PING, and passes everything else to the bot. Slow commands get a deferred reply
 * straight away and finish in a durable activity, because Discord only waits 3 seconds for a reply.
 *
 * @param request - The incoming HTTP request from Discord.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves to the HTTP response for the interaction.
 */
export async function interactions(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  const durableClient = getClient(context);
  context.log(`Http function processed request for url "${request.url}"`);

  await Config.initialize(durableClient);
  const signature: string | null = request.headers.get("x-signature-ed25519");
  const timestamp: string | null = request.headers.get("x-signature-timestamp");
  const rawBody: string = await request.text();

  // Check the signature before reading the body, so unsigned junk is rejected rather than parsed.
  const isValid: boolean = await verify(rawBody, signature, timestamp, Config.publicKey, crypto.subtle);
  if (!isValid) {
    return { status: 401, body: "Invalid request signature" };
  }

  const interaction = JSON.parse(rawBody) as APIInteraction;
  if (interaction.type === InteractionType.Ping) {
    return json({ type: InteractionResponseType.Pong });
  }

  if (shouldDefer(interaction)) {
    await durableClient.startNew("DeferredInteractionOrchestrator", { input: interaction });
    return json(deferredReply());
  }

  return json(await Config.discordBotService.handleInteraction(interaction));
}

app.http("interactions", {
  methods: ["POST"],
  extraInputs: [df.input.durableClient()],
  authLevel: "anonymous",
  handler: interactions,
});
