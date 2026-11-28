import { REST } from "@discordjs/rest";
import type { IQuestionStorage } from "../util/IQuestionStorage.interfaces.ts";
import { DurableClient, OrchestrationRuntimeStatus } from "durable-functions";
import type { QuizState } from "./quizState.interfaces.ts";
import { QuizManagerBase } from "./quizManagerBase.ts";
import type { AnswerEvent } from "./answerEvent.interfaces.ts";
import type { GuildQuizConfigStorage } from "../util/guildQuizConfigStorage.ts";
import { QuizEvent } from "./quizEvents.ts";
import type { LiveStatus } from "./quizProgress.ts";
import type { PlayerCorrection } from "./playerCorrection.ts";

/**
 * Generates an instance ID based on guild and channel IDs.
 *
 * @param guildId - The ID of the guild.
 * @param channelId - The ID of the channel.
 * @returns The generated instance ID, or null if either ID is missing.
 */
export function generateInstanceId(guildId: string, channelId: string): string | null {
  if (!channelId || !guildId) {
    return null;
  }
  return `${guildId}-${channelId}`;
}

/** Orchestration states in which the quiz can still receive events. */
const LiveStatuses: ReadonlySet<string> = new Set([
  OrchestrationRuntimeStatus.Running,
  OrchestrationRuntimeStatus.Pending,
]);

/**
 * Manages quiz functionality using Azure Durable Functions.
 *
 * Each quiz session is represented as a durable orchestration instance keyed
 * by `{guildId}-{channelId}`. The orchestrator handles question timing,
 * answer collection via raised events, and lifecycle management.
 */
export class DurableQuizManager extends QuizManagerBase {
  /** The Azure Durable Functions client used to manage orchestration instances. */
  private readonly durableClient: DurableClient;

  /**
   * Constructs a DurableQuizManager instance.
   *
   * @param rest - The REST client for Discord API.
   * @param quizStateStorage - Storage interface for quiz questions.
   * @param durableClient - The Azure Durable Functions client for managing orchestration instances.
   * @param configStorage - Storage interface for guild quiz configuration.
   */
  public constructor(
    rest: REST,
    quizStateStorage: IQuestionStorage,
    durableClient: DurableClient,
    configStorage: GuildQuizConfigStorage,
  ) {
    super(rest, quizStateStorage, configStorage);
    this.durableClient = durableClient;
  }

  /**
   * Passes a player's answer or hint request to the running quiz.
   *
   * @param guildId - The ID of the guild.
   * @param channelId - The ID of the channel.
   * @param event - What the player did.
   * @returns Whether the event reached a quiz.
   */
  public async raiseAnswer(guildId: string, channelId: string, event: AnswerEvent): Promise<boolean> {
    const instanceId = generateInstanceId(guildId, channelId);
    if (!instanceId) {
      return false;
    }

    try {
      await this.durableClient.raiseEvent(instanceId, QuizEvent.Answer, event, {});
      return true;
    } catch (error) {
      console.error(`Error submitting answer: ${String(error)}`);
      return false;
    }
  }

  /**
   * Reads the live status the orchestrator publishes as its custom status.
   *
   * @param guildId - The ID of the guild.
   * @param channelId - The ID of the channel.
   * @returns The status, or undefined if no quiz is running there.
   */
  public async getLiveStatus(guildId: string, channelId: string): Promise<LiveStatus | undefined> {
    const instanceId = generateInstanceId(guildId, channelId);
    if (!instanceId) {
      return undefined;
    }

    try {
      const status = await this.durableClient.getStatus(instanceId, { showInput: false });
      if (!LiveStatuses.has(status.runtimeStatus)) {
        return undefined;
      }
      const custom: unknown = status.customStatus;
      return custom && typeof custom === "object" ? (custom as LiveStatus) : undefined;
    } catch {
      // No instance has run in this channel yet.
      return undefined;
    }
  }

  /**
   * Whether a quiz orchestration is running, or waiting to start, in the channel.
   *
   * @param guildId - The ID of the guild.
   * @param channelId - The ID of the channel.
   * @returns True if a quiz can still receive events there.
   */
  public async isQuizRunning(guildId: string, channelId: string): Promise<boolean> {
    const instanceId = generateInstanceId(guildId, channelId);
    if (!instanceId) return false;
    try {
      const status = await this.durableClient.getStatus(instanceId, { showInput: false });
      return LiveStatuses.has(status.runtimeStatus);
    } catch {
      // No instance has run in this channel yet.
      return false;
    }
  }

  /**
   * Stops the quiz in the specified guild and channel by raising a "cancelQuiz" event on the durable orchestration,
   * so it closes its open question. Falls back to terminating the instance if the event cannot be raised. Does
   * nothing when no quiz is running, so a stop never fails on a channel that has never had a quiz.
   *
   * @param guildId - The ID of the guild.
   * @param channelId - The ID of the channel.
   * @returns A promise that resolves when the quiz is stopped.
   */
  public async stopQuiz(guildId: string, channelId: string): Promise<void> {
    const instanceId = generateInstanceId(guildId, channelId);
    if (!instanceId || !(await this.isQuizRunning(guildId, channelId))) {
      return;
    }

    try {
      await this.durableClient.raiseEvent(instanceId, QuizEvent.Cancel, {});
    } catch (error) {
      console.error(`Failed to send cancelQuiz event to instance ${instanceId}: ${String(error)}`);
      try {
        await this.durableClient.terminate(instanceId, "Quiz stopped");
      } catch (terminateError) {
        // It finished between the check and the stop.
        console.error(`Failed to terminate instance ${instanceId}: ${String(terminateError)}`);
      }
    }
  }

  /**
   * Starts a new durable orchestration instance ("QuizOrchestrator") for the given quiz state.
   *
   * @param quiz - The initial quiz state including questions, guild/channel IDs, and configuration.
   * @returns A promise that resolves when the orchestration is started.
   */
  public async runQuiz(quiz: QuizState): Promise<void> {
    const instanceId = generateInstanceId(quiz.guildId, quiz.channelId);
    if (!instanceId) {
      console.error("could not find a valid guild or channel id");
      return;
    }

    await this.durableClient.startNew("QuizOrchestrator", {
      input: quiz,
      instanceId: instanceId,
    });
  }

  /**
   * Raises the "nextQuestion" event: it closes the current question, or ends the pause between questions or rounds.
   *
   * @param guildId - The ID of the guild.
   * @param channelId - The ID of the channel.
   * @returns A promise that resolves when the event is raised.
   */
  public async nextQuizQuestion(guildId: string, channelId: string): Promise<void> {
    await this.raise(guildId, channelId, QuizEvent.NextQuestion);
  }

  /**
   * Raises the "skipRound" event, which ends the current round and shows its results.
   *
   * @param guildId - The ID of the guild.
   * @param channelId - The ID of the channel.
   * @returns A promise that resolves when the event is raised.
   */
  public async skipRound(guildId: string, channelId: string): Promise<void> {
    await this.raise(guildId, channelId, QuizEvent.SkipRound);
  }

  /**
   * Raises the "extendTime" event, which gives the open question more time.
   *
   * @param guildId - The ID of the guild.
   * @param channelId - The ID of the channel.
   * @param seconds - How many seconds to add.
   * @returns A promise that resolves when the event is raised.
   */
  public async extendTime(guildId: string, channelId: string, seconds: number): Promise<void> {
    await this.raise(guildId, channelId, QuizEvent.Extend, { seconds });
  }

  /**
   * Raises the "pauseQuiz" event, which stops the open question's clock.
   *
   * @param guildId - The ID of the guild.
   * @param channelId - The ID of the channel.
   * @returns A promise that resolves when the event is raised.
   */
  public async pauseQuiz(guildId: string, channelId: string): Promise<void> {
    await this.raise(guildId, channelId, QuizEvent.Pause);
  }

  /**
   * Raises the "resumeQuiz" event, which restarts a paused question's clock.
   *
   * @param guildId - The ID of the guild.
   * @param channelId - The ID of the channel.
   * @returns A promise that resolves when the event is raised.
   */
  public async resumeQuiz(guildId: string, channelId: string): Promise<void> {
    await this.raise(guildId, channelId, QuizEvent.Resume);
  }

  /**
   * Raises the "correctPlayer" event on the channel's quiz, if one is running.
   *
   * @param guildId - The ID of the guild.
   * @param channelId - The ID of the channel.
   * @param correction - The quizmaster's fix to a player.
   * @returns Whether a quiz was running to receive it.
   */
  public async correctPlayer(guildId: string, channelId: string, correction: PlayerCorrection): Promise<boolean> {
    // Without this check the event would wait unseen on a finished game.
    if (!(await this.getLiveStatus(guildId, channelId))) return false;
    await this.raise(guildId, channelId, QuizEvent.Correct, correction);
    return true;
  }

  /**
   * Raises an event on the channel's quiz orchestration.
   *
   * @param guildId - The ID of the guild.
   * @param channelId - The ID of the channel.
   * @param eventName - The event to raise.
   * @param payload - The event data.
   * @returns A promise that resolves when the event is raised.
   */
  private async raise(guildId: string, channelId: string, eventName: QuizEvent, payload: object = {}): Promise<void> {
    const instanceId = generateInstanceId(guildId, channelId);
    if (!instanceId) {
      console.error("could not find a valid guild or channel id");
      return;
    }

    await this.durableClient.raiseEvent(instanceId, eventName, payload, {});
  }
}
