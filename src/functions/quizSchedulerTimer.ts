import { app, type InvocationContext, type Timer } from "@azure/functions";
import * as df from "durable-functions";
import {
  type APIChannel,
  type APIGuildScheduledEvent,
  ChannelType,
  type RESTPatchAPIGuildScheduledEventJSONBody,
  type RESTPostAPIGuildScheduledEventJSONBody,
  GuildScheduledEventEntityType,
  GuildScheduledEventPrivacyLevel,
  GuildScheduledEventStatus,
  Routes,
} from "discord-api-types/v10";
import { Config } from "../util/config.ts";
import type { GuildQuizConfig, QuizSchedule } from "../quizConfig.interfaces.ts";
import { Temporal } from "temporal-polyfill";
import { dueStart, EventDuration, startNeedingEvent } from "../handlers/quizSchedules.ts";
import { limitText } from "../handlers/quizMessages.ts";
import { quizStarted } from "../handlers/quizManagerBase.ts";

/** Discord allows 1 to 100 characters for an event's name and location. */
const EventTextMax = 100;

/** Where a Discord event happens: the entity fields of the create request. */
type EventLocation = Pick<RESTPostAPIGuildScheduledEventJSONBody, "entity_type" | "channel_id" | "entity_metadata">;

/**
 * Works out where a Discord event can happen, best first. A voice or stage channel hosts the event itself, so members
 * join the call and play in its chat; a text channel is named as an external location. A stage event also needs
 * Manage Channels, Mute Members and Move Members, so an external event naming the stage is offered as a fallback.
 *
 * @param channelId - The quiz channel.
 * @returns The event locations to try, in order.
 */
export async function eventLocations(channelId: string): Promise<EventLocation[]> {
  const channel = (await Config.rest.get(Routes.channel(channelId))) as APIChannel;
  const external: EventLocation = {
    entity_type: GuildScheduledEventEntityType.External,
    entity_metadata: { location: limitText(channel.name ? `#${channel.name}` : "In the quiz channel", EventTextMax) },
  };
  if (channel.type === ChannelType.GuildVoice) {
    return [{ entity_type: GuildScheduledEventEntityType.Voice, channel_id: channelId }];
  }
  if (channel.type === ChannelType.GuildStageVoice) {
    return [{ entity_type: GuildScheduledEventEntityType.StageInstance, channel_id: channelId }, external];
  }
  return [external];
}

/**
 * Creates the Discord event for a scheduled quiz, trying each location until one is accepted.
 *
 * @param guildId - The guild.
 * @param schedule - The schedule.
 * @param start - When the quiz starts.
 * @returns The created event's ID.
 */
async function createDiscordEvent(guildId: string, schedule: QuizSchedule, start: Temporal.Instant): Promise<string> {
  const daily = schedule.questionCount === 1;
  const base = {
    name: limitText(daily ? `Question of the day: ${schedule.bankName}` : `Quiz: ${schedule.bankName}`, EventTextMax),
    description: "Answer with the buttons in the channel's chat. Top three get the glory!",
    privacy_level: GuildScheduledEventPrivacyLevel.GuildOnly,
    scheduled_start_time: start.toString(),
    scheduled_end_time: start.add(EventDuration).toString(),
  };

  const locations = await eventLocations(schedule.channelId);
  let lastError: unknown;
  for (const location of locations) {
    try {
      const event = (await Config.rest.post(Routes.guildScheduledEvents(guildId), {
        body: { ...base, ...location } satisfies RESTPostAPIGuildScheduledEventJSONBody,
      })) as APIGuildScheduledEvent;
      return event.id;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

/**
 * Starts the Discord event made for this quiz. Discord starts external events itself, but leaves voice and stage
 * events scheduled until the app starts them, and cancels them a few hours later otherwise.
 *
 * @param guildId - The guild.
 * @param schedule - The schedule, with the event it created.
 * @param start - The start that is running now.
 * @param context - The invocation context, for logging.
 * @returns A promise that resolves once the event is started, or the attempt has failed.
 */
async function startDiscordEvent(
  guildId: string,
  schedule: QuizSchedule,
  start: Temporal.Instant,
  context: InvocationContext,
): Promise<void> {
  if (!schedule.discordEventId || !schedule.eventCreatedForUtc) return;
  if (Temporal.Instant.compare(Temporal.Instant.from(schedule.eventCreatedForUtc), start) !== 0) return;
  try {
    await Config.rest.patch(Routes.guildScheduledEvent(guildId, schedule.discordEventId), {
      body: { status: GuildScheduledEventStatus.Active } satisfies RESTPatchAPIGuildScheduledEventJSONBody,
    });
  } catch (error) {
    // An external event may already have started on its own; a missing event was deleted by someone.
    context.log(`Could not start Discord event ${schedule.discordEventId}: ${String(error)}`);
  }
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
      await startDiscordEvent(config.guildId, schedule, start, context);
      try {
        const manager = await Config.quizManagerFactory.getQuizManager(config.guildId);
        const response = await manager.startQuiz({
          guildId: config.guildId,
          channelId: schedule.channelId,
          bankName: schedule.bankName,
          randomCount: schedule.questionCount,
          shuffle: true,
          locale: config.locale,
        });
        // A start is refused, for example when a game is already running there; that game is left alone.
        if (quizStarted(response)) {
          context.log(`Started scheduled quiz ${schedule.scheduleId} in guild ${config.guildId}`);
        } else {
          context.warn(`Scheduled quiz ${schedule.scheduleId} did not start: ${JSON.stringify(response)}`);
        }
      } catch (error) {
        context.error(`Scheduled quiz ${schedule.scheduleId} could not start: ${String(error)}`);
      }
    }

    const eventStart = startNeedingEvent(updated, now);
    if (eventStart !== undefined) {
      updated.eventCreatedForUtc = eventStart.toString();
      updated.discordEventId = undefined;
      changed = true;
      try {
        updated.discordEventId = await createDiscordEvent(config.guildId, schedule, eventStart);
      } catch (error) {
        // The bot needs Create Events (and View Channel and Connect for a voice channel); the quiz still runs without it.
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
