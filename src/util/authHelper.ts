import { HttpRequest, type HttpResponseInit, InvocationContext } from "@azure/functions";
import { Config } from "./config.ts";
import type { RESTAPIPartialCurrentUserGuild, APIUser } from "discord-api-types/v10";
import { canManageGuild } from "./quizMasterAccess.ts";
import { Temporal } from "temporal-polyfill";

/** A user allowed to edit a guild's quizzes. */
export interface QuizMasterAuth {
  /** The Discord user ID. */
  userId: string;
  /** The guild being edited. */
  guildId: string;
  /** Whether the user owns the guild or has Manage Server, and so may change who the quizmasters are. */
  canManageGuild: boolean;
}

/**
 * Result of an authentication + quizmaster check.
 * Either the {@link QuizMasterAuth} on success, or an {@link HttpResponseInit} error response to return to the caller.
 */
export type AuthResult = QuizMasterAuth | HttpResponseInit;

/**
 * Type guard that checks whether an {@link AuthResult} is an error HTTP response.
 *
 * @param result - The auth result to check.
 * @returns `true` if the result is an HTTP error response.
 */
export function isErrorResponse(result: AuthResult): result is HttpResponseInit {
  return 'status' in result;
}

/**
 * Validates the request's Discord OAuth2 bearer token and checks that the user is a quizmaster in the
 * guild named by the `guildId` query parameter: its owner, a member with Manage Server, or a member
 * of the guild's quizmaster Discord role.
 *
 * @param req - The incoming HTTP request (must include an `Authorization` header and `guildId` query param).
 * @param context - The Azure Functions invocation context for logging.
 * @returns The authenticated user on success, or an HTTP error response.
 */
export async function validateAuthAndQuizMasterAccess(
  req: HttpRequest,
  context: InvocationContext
): Promise<AuthResult> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) {
    console.error("no authorization token");
    return {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify('Authorization token is missing'),
    };
  }

  const token = authHeader.split(' ')[1];
  if (!token) {
    console.error("invalid authorization token");
    return {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify('Invalid token'),
    };
  }

  try {
    const guildId = req.query.get('guildId');
    if (!guildId) {
      console.error("no guild id");
      return {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify('Required field: guildId'),
      };
    }

    const signedIn = await signedInUser(token);
    if (typeof signedIn === "string") {
      console.error(signedIn);
      return {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(signedIn),
      };
    }

    const { user, guilds: userGuilds } = signedIn;
    const userGuild = userGuilds.find(guild => guild.id === guildId);
    // The quizmaster check needs the shared storage and Discord clients, which may not be set up yet on a new worker.
    await Config.initialize();
    if (
      !userGuild ||
      !(await Config.quizMasterAccess.isUserQuizMaster(guildId, user.id, {
        isOwner: userGuild.owner,
        permissions: userGuild.permissions,
      }))
    ) {
      console.error(`user ${user.id} is not a quizmaster in guild ${guildId}`);

      return {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify('Only quizmasters can edit this server\'s quizzes'),
      };
    }

    return {
      userId: user.id,
      guildId,
      canManageGuild: userGuild.owner || canManageGuild(userGuild.permissions),
    };
  } catch (error) {
    // Reaching Discord or storage failed; that is not a bad sign-in, so the website should not sign the user out.
    context.error(`Authorization error: ${String(error)}`);
    return {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify('Could not check your access right now. Try again shortly.'),
    };
  }
}

/** Discord returns at most this many guilds per page of `/users/@me/guilds`. */
const GuildsPerPage = 200;

/** How long a signed-in user's details are reused, so the control room's polling does not hit Discord's limits. */
const SignInCacheMs = 60_000;

/** A signed-in user and the guilds they are in. */
interface SignedInUser {
  user: APIUser;
  guilds: RESTAPIPartialCurrentUserGuild[];
}

/** Recent sign-in lookups by token, with when each expires. */
const signInCache = new Map<string, { expiresAt: number; value: SignedInUser }>();

/**
 * Looks up the user a token belongs to and every guild they are in, reading all pages of the guild list.
 * Lookups are kept for a minute.
 *
 * @param token - The user's OAuth2 access token.
 * @returns The user and their guilds, or why they could not be read.
 */
export async function signedInUser(token: string): Promise<SignedInUser | string> {
  const now = Temporal.Now.instant().epochMilliseconds;
  const cached = signInCache.get(token);
  if (cached && cached.expiresAt > now) return cached.value;

  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const guilds: RESTAPIPartialCurrentUserGuild[] = [];
  let after = "0";
  for (;;) {
    const response = await fetch(`https://discord.com/api/v10/users/@me/guilds?limit=${GuildsPerPage}&after=${after}`, { headers });
    if (!response.ok) return "Could not get the user guilds";
    const page = (await response.json()) as RESTAPIPartialCurrentUserGuild[];
    guilds.push(...page);
    if (page.length < GuildsPerPage) break;
    // Guilds come in ID order, so the next page starts after the last one here.
    after = page.reduce((_last, guild) => guild.id, after);
  }

  const userResponse = await fetch("https://discord.com/api/v10/users/@me", { headers });
  if (!userResponse.ok) return "Could not get the user details";

  const value = { user: (await userResponse.json()) as APIUser, guilds };
  // Drop expired lookups so tokens do not pile up in a long-running worker.
  for (const [key, entry] of signInCache) if (entry.expiresAt <= now) signInCache.delete(key);
  signInCache.set(token, { expiresAt: now + SignInCacheMs, value });
  return value;
}

/**
 * Forgets a cached sign-in after its token is revoked, or every cached sign-in.
 *
 * @param token - The revoked token; leave it out to forget them all.
 */
export function forgetSignIn(token?: string): void {
  if (token === undefined) signInCache.clear();
  else signInCache.delete(token);
}

/**
 * Represents a successful token validation, containing the bearer token.
 */
export interface ValidationSuccess {
  /** The validated Discord OAuth2 bearer token. */
  token: string;
}

/**
 * Result of a token-only validation check.
 * Either a {@link ValidationSuccess} or an {@link HttpResponseInit} error response.
 */
export type ValidationResult = ValidationSuccess | HttpResponseInit;

/**
 * Type guard that checks whether a {@link ValidationResult} is a successful validation.
 *
 * @param successInfo - The validation result to check.
 * @returns `true` if the result contains a valid token.
 */
export function isValidationSuccess(successInfo: ValidationResult): successInfo is ValidationSuccess {
  return 'token' in successInfo;
}

/**
 * Validates the request's Discord OAuth2 bearer token by calling the
 * Discord `users/@me` endpoint.
 *
 * Does not check guild membership or ownership -- use
 * {@link validateAuthAndGuildOwnership} for that.
 *
 * @param req - The incoming HTTP request (must include an `Authorization` header).
 * @param context - The Azure Functions invocation context for logging.
 * @returns The validated token on success, or an HTTP error response.
 */
export async function validateAuth(
  req: HttpRequest,
  context: InvocationContext
): Promise<ValidationResult> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) {
    context.error(`No valid auth header`);
    return {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify('Authorization token is missing'),
    };
  }

  const token = authHeader.split(' ')[1];
  if (!token) {
    context.error(`No valid auth token specified`);
    return {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify('No auth token'),
    };
  }

  try {
    const headers = {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    const userResponse = await fetch('https://discord.com/api/v10/users/@me', { headers });
    if (!userResponse.ok) {
      return {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify('Invalid Token'),
      };
    }

    return { token };
  } catch (error) {
    context.error(`Invalid token: ${String(error)}`);
    return {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify('Invalid token'),
    };
  }
}
