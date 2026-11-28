import {
  app,
  type HttpRequest,
  type HttpResponseInit,
  type InvocationContext,
} from "@azure/functions";
import { Config } from "../util/config.ts";
import {
  isErrorResponse,
  validateAuthAndQuizMasterAccess,
} from "../util/authHelper.ts";
import type { GuildQuizConfig } from "../quizConfig.interfaces.ts";
import { type APIRole, Routes } from "discord-api-types/v10";
import type { GuildRolesResponse } from "../../shared/api.interfaces.ts";
import { guildQuizChannels } from "../util/guildChannels.ts";

/**
 * Retrieves the guild quiz configuration for the authenticated guild.
 * Accepts an optional "scope" query parameter (defaults to "default").
 *
 * @param req - The incoming HTTP request.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves to the HTTP response containing the guild config or an error.
 */
export async function getGuildConfigHandler(
  req: HttpRequest,
  context: InvocationContext,
): Promise<HttpResponseInit> {
  const authResult = await validateAuthAndQuizMasterAccess(req, context);
  if (isErrorResponse(authResult)) return authResult;
  const { guildId } = authResult;

  await Config.initialize();

  const scope: string = req.query.get("scope") ?? "default";

  try {
    const config = await Config.guildQuizConfigStorage.getConfig(
      guildId,
      scope,
    );

    return {
      status: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(config ?? null),
    };
  } catch (error) {
    context.error(`Could not retrieve guild config: ${String(error)}`);
    return {
      status: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify("Error retrieving guild config"),
    };
  }
}

/**
 * Creates or updates the guild quiz configuration for the authenticated guild.
 * Parses a GuildQuizConfig JSON body and validates the required "scope" field.
 *
 * @param req - The incoming HTTP request containing the config JSON body.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves to the HTTP response indicating success or failure.
 */
export async function upsertGuildConfigHandler(
  req: HttpRequest,
  context: InvocationContext,
): Promise<HttpResponseInit> {
  const authResult = await validateAuthAndQuizMasterAccess(req, context);
  if (isErrorResponse(authResult)) return authResult;
  const { guildId, canManageGuild } = authResult;

  await Config.initialize();

  try {
    let requestBody: GuildQuizConfig;
    try {
      requestBody = JSON.parse(await req.text()) as GuildQuizConfig;
    } catch {
      return {
        status: 400,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("Invalid JSON body"),
      };
    }

    if (!requestBody.scope) {
      return {
        status: 400,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("Required field: scope"),
      };
    }

    requestBody.guildId = guildId;

    // Quizmasters can change quiz settings, but only server managers decide who the quizmasters are, and which role
    // the bot hands to winners: the bot gives that role away, so a quizmaster could otherwise win a staff role.
    const existing = await Config.guildQuizConfigStorage.getConfig(guildId, requestBody.scope);
    if (
      !canManageGuild &&
      (requestBody.quizMasterRoleId !== existing?.quizMasterRoleId || requestBody.winnerRoleId !== existing?.winnerRoleId)
    ) {
      return {
        status: 403,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify("Only server managers can change the quizmaster and champion roles"),
      };
    }

    // A schedule may only post in this server's own channels.
    if (requestBody.schedules && requestBody.schedules.length > 0) {
      const channels = new Set((await guildQuizChannels(Config.rest, guildId)).map((channel) => channel.id));
      if (requestBody.schedules.some((schedule) => !channels.has(schedule.channelId))) {
        return {
          status: 400,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify("Every schedule needs a text, voice or stage channel in this server"),
        };
      }
    }

    // The bot keeps track of who holds the winner role and when each schedule last ran; the web page does not send these.
    requestBody.lastWinnerUserIds = existing?.lastWinnerUserIds;
    requestBody.schedules = requestBody.schedules?.map((schedule) => {
      const previous = existing?.schedules?.find((s) => s.scheduleId === schedule.scheduleId);
      return {
        ...schedule,
        lastRunUtc: previous?.lastRunUtc,
        eventCreatedForUtc: previous?.eventCreatedForUtc,
        discordEventId: previous?.discordEventId,
      };
    });

    await Config.guildQuizConfigStorage.upsertConfig(requestBody);

    return {
      status: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify("Config updated successfully"),
    };
  } catch (error) {
    context.error(`Could not update guild config: ${String(error)}`);
    return {
      status: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify("Error updating guild config"),
    };
  }
}

/**
 * Lists the guild's Discord roles a quizmaster role can be chosen from, and says whether the caller may change it.
 * Leaves out `@everyone` and roles managed by integrations, which cannot be given to members.
 *
 * @param req - The incoming HTTP request.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves to the HTTP response with the roles, or an error.
 */
export async function getGuildRolesHandler(
  req: HttpRequest,
  context: InvocationContext,
): Promise<HttpResponseInit> {
  const authResult = await validateAuthAndQuizMasterAccess(req, context);
  if (isErrorResponse(authResult)) return authResult;
  const { guildId, canManageGuild } = authResult;

  await Config.initialize();

  try {
    const roles = (await Config.rest.get(Routes.guildRoles(guildId))) as APIRole[];
    const body: GuildRolesResponse = {
      canManageGuild,
      roles: roles
        .filter((role) => role.id !== guildId && !role.managed)
        .toSorted((a, b) => b.position - a.position)
        .map((role) => ({ id: role.id, name: role.name, color: role.colors.primary_color })),
    };

    return {
      status: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    };
  } catch (error) {
    context.error(`Could not list guild roles: ${String(error)}`);
    return {
      status: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify("Error listing guild roles"),
    };
  }
}

app.http("getGuildRoles", {
  methods: ["GET"],
  authLevel: "anonymous",
  handler: getGuildRolesHandler,
});

app.http("getGuildConfig", {
  methods: ["GET"],
  authLevel: "anonymous",
  handler: getGuildConfigHandler,
});

app.http("upsertGuildConfig", {
  methods: ["PUT"],
  authLevel: "anonymous",
  handler: upsertGuildConfigHandler,
});
