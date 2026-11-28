import { app, type InvocationContext, type Timer } from "@azure/functions";
import { Config } from "../util/config.ts";

/**
 * Timer trigger that keeps Discord's copy of the bot's slash commands up to date. It only calls Discord when the
 * commands have changed, such as after a deployment that adds one.
 *
 * @param _timer - The timer information.
 * @param context - The invocation context.
 * @returns A promise that resolves when the commands are in sync.
 */
export async function commandSyncTimer(_timer: Timer, context: InvocationContext): Promise<void> {
  await Config.initialize();
  if (await Config.discordBotService.syncCommands()) {
    context.log("Registered the slash commands with Discord.");
  }
}

app.timer("commandSync", {
  schedule: "0 */10 * * * *",
  // Run once when the app starts too, so a deployment's new commands do not wait for the next tick.
  runOnStartup: true,
  handler: commandSyncTimer,
});
