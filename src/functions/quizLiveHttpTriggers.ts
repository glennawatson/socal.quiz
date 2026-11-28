import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from "@azure/functions";
import * as df from "durable-functions";
import {
  type APIGuildChannel,
  type APIGuildStageVoiceChannel,
  type APIGuildVoiceChannel,
  type APINewsChannel,
  type APITextChannel,
  ChannelType,
  InteractionResponseType,
  type RESTGetAPIGuildChannelsResult,
  Routes,
} from "discord-api-types/v10";
import { Config } from "../util/config.ts";
import { isErrorResponse, validateAuthAndQuizMasterAccess } from "../util/authHelper.ts";
import { DurableQuizManager } from "../handlers/durableQuizManager.ts";
import { QuizAdvanceMode, QuizFormat } from "../quizConfig.interfaces.ts";
import { periodKey } from "../handlers/actions/leaderboardCommands.ts";
import type {
  ChannelView,
  LiveControlAction,
  LiveControlRequest,
  LiveQuizView,
  StartQuizRequest,
} from "../../shared/live.interfaces.ts";
import type { GameHistoryResponse, LeaderboardEntry, LeaderboardResponse } from "../../shared/history.interfaces.ts";
import { memberNames } from "../util/memberNames.ts";

/**
 * Builds a JSON response.
 *
 * @param status - The HTTP status.
 * @param body - The body.
 * @returns The response.
 */
function json(status: number, body: unknown): HttpResponseInit {
  return { status, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

/**
 * Creates a quiz manager bound to this invocation's durable client.
 *
 * @param context - The invocation context.
 * @returns The quiz manager.
 */
async function managerFor(context: InvocationContext): Promise<DurableQuizManager> {
  const client = df.getClient(context);
  await Config.initialize(client);
  return new DurableQuizManager(Config.rest, Config.questionStorage, client, Config.guildQuizConfigStorage);
}

/**
 * Returns the live status of the quiz in a channel, for the control panel.
 *
 * @param req - The request, with a `channelId` query parameter.
 * @param context - The invocation context.
 * @returns The status, or null when no quiz is running.
 */
export async function getLiveQuizHandler(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  const auth = await validateAuthAndQuizMasterAccess(req, context);
  if (isErrorResponse(auth)) return auth;
  const channelId = req.query.get("channelId");
  if (!channelId) return json(400, "Required query parameter: channelId");

  try {
    const manager = await managerFor(context);
    const status = await manager.getLiveStatus(auth.guildId, channelId);
    if (!status) return json(200, null);

    // The panel is for quizmasters, but the 50:50 picks are not needed there; leave them out.
    const { fiftyFiftyAnswerIds: _fiftyFifty, ...view } = status;
    const names = await memberNames(Config.rest, auth.guildId, status.leaders.map((l) => l.userId));
    const body: LiveQuizView = { ...view, names };
    return json(200, body);
  } catch (error) {
    context.error(`Could not read the live quiz: ${String(error)}`);
    return json(500, "Error reading the live quiz");
  }
}

/**
 * Channels a quiz can be played in. Voice and stage channels count because each has its own text chat,
 * so players can answer in the chat beside the call.
 */
const QuizChannelTypes: ReadonlySet<ChannelType> = new Set([
  ChannelType.GuildText,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildVoice,
  ChannelType.GuildStageVoice,
]);

/** A channel a quiz can be played in; each of these has a name and a sorting position. */
type QuizChannel = APITextChannel | APINewsChannel | APIGuildVoiceChannel | APIGuildStageVoiceChannel;

/**
 * Whether a guild channel can host a quiz.
 *
 * @param channel - The channel.
 * @returns True for text, announcement, voice and stage channels.
 */
function isQuizChannel(channel: APIGuildChannel): channel is QuizChannel {
  return QuizChannelTypes.has(channel.type);
}

/** The controls the panel can send. */
const Actions: readonly LiveControlAction[] = ["next", "skipRound", "extend", "pause", "resume", "stop"];

/**
 * Sends a quizmaster control to the quiz in a channel.
 *
 * @param req - The request, with a {@link LiveControlRequest} body.
 * @param context - The invocation context.
 * @returns 200 when the control is sent.
 */
export async function controlLiveQuizHandler(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  const auth = await validateAuthAndQuizMasterAccess(req, context);
  if (isErrorResponse(auth)) return auth;

  let body: LiveControlRequest;
  try {
    body = (await req.json()) as LiveControlRequest;
  } catch {
    return json(400, "Invalid JSON body");
  }
  if (!body.channelId || !Actions.includes(body.action)) return json(400, "Required fields: channelId, action");

  try {
    const manager = await managerFor(context);
    const { guildId } = auth;
    switch (body.action) {
      case "next":
        await manager.nextQuizQuestion(guildId, body.channelId);
        break;
      case "skipRound":
        await manager.skipRound(guildId, body.channelId);
        break;
      case "extend":
        await manager.extendTime(guildId, body.channelId, body.seconds ?? 10);
        break;
      case "pause":
        await manager.pauseQuiz(guildId, body.channelId);
        break;
      case "resume":
        await manager.resumeQuiz(guildId, body.channelId);
        break;
      case "stop":
        await manager.stopQuiz(guildId, body.channelId);
        break;
    }
    return json(200, "OK");
  } catch (error) {
    context.error(`Could not control the live quiz: ${String(error)}`);
    return json(500, "Error controlling the live quiz");
  }
}

/**
 * Starts a quiz from the web.
 *
 * @param req - The request, with a {@link StartQuizRequest} body.
 * @param context - The invocation context.
 * @returns The bot's message about the start.
 */
export async function startLiveQuizHandler(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  const auth = await validateAuthAndQuizMasterAccess(req, context);
  if (isErrorResponse(auth)) return auth;

  let body: StartQuizRequest;
  try {
    body = (await req.json()) as StartQuizRequest;
  } catch {
    return json(400, "Invalid JSON body");
  }
  if (!body.channelId || !body.bankName) return json(400, "Required fields: channelId, bankName");

  try {
    const manager = await managerFor(context);
    const response = await manager.startQuiz({
      guildId: auth.guildId,
      channelId: body.channelId,
      bankName: body.bankName,
      advanceMode: Object.values(QuizAdvanceMode).find((mode) => mode === body.advanceMode),
      format: Object.values(QuizFormat).find((format) => format === body.format),
      questionSelection: body.questions,
      round: body.round,
      randomCount: body.count,
      tag: body.tag,
      shuffle: body.shuffle,
    });
    const message =
      response.type === InteractionResponseType.ChannelMessageWithSource ? (response.data.content ?? "") : "";
    const started = message.startsWith("Quiz started");
    return json(started ? 200 : 400, message);
  } catch (error) {
    context.error(`Could not start the quiz: ${String(error)}`);
    return json(500, "Error starting the quiz");
  }
}

/**
 * Lists the guild's text channels a quiz can run in.
 *
 * @param req - The request.
 * @param context - The invocation context.
 * @returns The channels, in Discord's order.
 */
export async function getGuildChannelsHandler(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  const auth = await validateAuthAndQuizMasterAccess(req, context);
  if (isErrorResponse(auth)) return auth;
  await Config.initialize();

  try {
    const channels = (await Config.rest.get(Routes.guildChannels(auth.guildId))) as RESTGetAPIGuildChannelsResult;
    const views: ChannelView[] = channels
      .filter(isQuizChannel)
      .map((c) => ({
        id: c.id,
        name: c.name,
        position: c.position,
        voice: c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice,
      }))
      .toSorted((a, b) => Number(a.voice) - Number(b.voice) || a.position - b.position);
    return json(200, views);
  } catch (error) {
    context.error(`Could not list channels: ${String(error)}`);
    return json(500, "Error listing channels");
  }
}

/**
 * Lists the guild's recent games, with how each question went.
 *
 * @param req - The request.
 * @param context - The invocation context.
 * @returns The games, newest first.
 */
export async function getGameHistoryHandler(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  const auth = await validateAuthAndQuizMasterAccess(req, context);
  if (isErrorResponse(auth)) return auth;
  await Config.initialize();

  try {
    const games = await Config.gameHistoryStorage.list(auth.guildId, 25);
    const players = games.flatMap((game) => [...game.winners, ...Object.keys(game.scores)]);
    const body: GameHistoryResponse = { games, names: await memberNames(Config.rest, auth.guildId, players) };
    return json(200, body);
  } catch (error) {
    context.error(`Could not list games: ${String(error)}`);
    return json(500, "Error listing games");
  }
}

/**
 * Returns a leaderboard: `period` is "all", "month" or "week".
 *
 * @param req - The request.
 * @param context - The invocation context.
 * @returns The top players.
 */
export async function getLeaderboardHandler(req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  const auth = await validateAuthAndQuizMasterAccess(req, context);
  if (isErrorResponse(auth)) return auth;
  await Config.initialize();

  try {
    const rows = await Config.playerStatsStorage.leaderboard(auth.guildId, periodKey(req.query.get("period") ?? undefined), 25);
    const entries: LeaderboardEntry[] = rows.map((r) => ({
      userId: r.userId,
      points: r.points,
      games: r.games,
      wins: r.wins,
      correct: r.correct,
      answered: r.answered,
    }));
    const body: LeaderboardResponse = {
      entries,
      names: await memberNames(Config.rest, auth.guildId, entries.map((e) => e.userId)),
    };
    return json(200, body);
  } catch (error) {
    context.error(`Could not read the leaderboard: ${String(error)}`);
    return json(500, "Error reading the leaderboard");
  }
}

app.http("getLiveQuiz", {
  methods: ["GET"],
  authLevel: "anonymous",
  extraInputs: [df.input.durableClient()],
  handler: getLiveQuizHandler,
});
app.http("controlLiveQuiz", {
  methods: ["POST"],
  authLevel: "anonymous",
  extraInputs: [df.input.durableClient()],
  handler: controlLiveQuizHandler,
});
app.http("startLiveQuiz", {
  methods: ["POST"],
  authLevel: "anonymous",
  extraInputs: [df.input.durableClient()],
  handler: startLiveQuizHandler,
});
app.http("getGuildChannels", { methods: ["GET"], authLevel: "anonymous", handler: getGuildChannelsHandler });
app.http("getGameHistory", { methods: ["GET"], authLevel: "anonymous", handler: getGameHistoryHandler });
app.http("getLeaderboard", { methods: ["GET"], authLevel: "anonymous", handler: getLeaderboardHandler });
