import { app, type InvocationContext, type Timer } from "@azure/functions";
import * as df from "durable-functions";
import {
  type APIChannel,
  ChannelType,
  type RESTPostAPIGuildScheduledEventJSONBody,
  GuildScheduledEventEntityType,
  GuildScheduledEventPrivacyLevel,
  Routes,
} from "discord-api-types/v10";
import { Config } from "../util/config.ts";
import type { GuildQuizConfig, QuizSchedule } from "../quizConfig.interfaces.ts";
import { Temporal } from "temporal-polyfill";
import { dueStart, EventDuration, startNeedingEvent } from "../handlers/quizSchedules.ts";
import { limitText } from "../handlers/quizMessages.ts";

/** Discord allows 1 to 100 characters for an event's name and location. */
const EventTextMax = 100;

/**
 * Works out where a Discord event happens. A voice or stage channel hosts the event itself, so members join the
 * call and play in its chat; a text channel is named as an external location.
 *
 * @param channelId - The quiz channel.
 * @returns The event's entity fields.
 */
export async function eventLocation(
  channelId: string,
): Promise<Pick<RESTPostAPIGuildScheduledEventJSONBody, "entity_type" | "channel_id" | "entity_metadata">> {
  const channel = (await Config.rest.get(Routes.channel(channelId))) as APIChannel;
  if (channel.type === ChannelType.GuildVoice) {
    return { entity_type: GuildScheduledEventEntityType.Voice, channel_id: channelId };
  }
  if (channel.type === ChannelType.GuildStageVoice) {
    return { entity_type: GuildScheduledEventEntityType.StageInstance, channel_id: channelId };
  }
  return {
    entity_type: GuildScheduledEventEntityType.External,
    entity_metadata: { location: limitText(channel.name ? `#${channel.name}` : "In the quiz channel", EventTextMax) },
  };
}

/**
 * Starts a scheduled quiz, and creates its Discord event, for one guild's schedules.
 *
 * @param config - The guild's guild-wide config.
 * @param now - The current time.
 * @param context - The invocation context, for logging.
 * @returns The schedules with their bookkeeping updated, or undefined if nothing changed.
 */
export async function runGuildSchedules(
  config: GuildQuizConfig,
  now: Temporal.Instant,
  context: InvocationContext,
): Promise<QuizSchedule[] | undefined> {
  let changed = false;
  const schedules: QuizSchedule[] = [];

  for (const schedule of config.schedules ?? []) {
    const updated = { ...schedule };

    const start = dueStart(schedule, now);
    if (start !== undefined) {
      updated.lastRunUtc = now.toString();
      changed = true;
      try {
        const manager = await Config.quizManagerFactory.getQuizManager(config.guildId);
        await manager.startQuiz({
          guildId: config.guildId,
          channelId: schedule.channelId,
          bankName: schedule.bankName,
          randomCount: schedule.questionCount,
          shuffle: true,
          locale: config.locale,
        });
        context.log(`Started scheduled quiz ${schedule.scheduleId} in guild ${config.guildId}`);
      } catch (error) {
        context.error(`Scheduled quiz ${schedule.scheduleId} could not start: ${String(error)}`);
      }
    }

    const eventStart = startNeedingEvent(updated, now);
    if (eventStart !== undefined) {
      updated.eventCreatedForUtc = eventStart.toString();
      changed = true;
      try {
        const daily = schedule.questionCount === 1;
        await Config.rest.post(Routes.guildScheduledEvents(config.guildId), {
          body: {
            name: limitText(daily ? `Question of the day: ${schedule.bankName}` : `Quiz: ${schedule.bankName}`, EventTextMax),
            description: "Answer with the buttons in the channel's chat. Top three get the glory!",
            privacy_level: GuildScheduledEventPrivacyLevel.GuildOnly,
            scheduled_start_time: eventStart.toString(),
            scheduled_end_time: eventStart.add(EventDuration).toString(),
            ...(await eventLocation(schedule.channelId)),
          } satisfies RESTPostAPIGuildScheduledEventJSONBody,
        });
      } catch (error) {
        // The bot needs the Create Events permission; the quiz still runs without the event.
        context.warn(`Could not create a Discord event for ${schedule.scheduleId}: ${String(error)}`);
      }
    }

    schedules.push(updated);
  }

  return changed ? schedules : undefined;
}

/**
 * Timer trigger that runs every five minutes: starts due scheduled quizzes and creates upcoming Discord events.
 *
 * @param _timer - The timer information.
 * @param context - The invocation context.
 * @returns A promise that resolves when every guild is checked.
 */
export async function quizSchedulerTimer(_timer: Timer, context: InvocationContext): Promise<void> {
  await Config.initialize(df.getClient(context));
  const now = Temporal.Now.instant();

  for (const config of await Config.guildQuizConfigStorage.listGuildConfigs()) {
    if (!config.schedules || config.schedules.length === 0) continue;
    const schedules = await runGuildSchedules(config, now, context);
    if (schedules) {
      // Read again so a quiz that just finished and handed on the winner role is not overwritten.
      const latest = (await Config.guildQuizConfigStorage.getConfig(config.guildId, config.scope)) ?? config;
      await Config.guildQuizConfigStorage.upsertConfig({ ...latest, schedules });
    }
  }
}

app.timer("quizScheduler", {
  schedule: "0 */5 * * * *",
  extraInputs: [df.input.durableClient()],
  handler: quizSchedulerTimer,
});
