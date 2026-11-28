import type { REST } from "@discordjs/rest";
import { type APIGuildMember, Routes } from "discord-api-types/v10";

/** At most this many members are looked up per request, so a long history cannot flood Discord. */
export const MaxNameLookups = 50;

/** How long a looked-up name is reused. The live panel polls every few seconds, so names must not be fetched each time. */
export const NameCacheMs = 10 * 60_000;

/** Names already looked up, keyed by guild and user, with when they expire. Members who left are cached as undefined. */
const cache = new Map<string, { name: string | undefined; expires: number }>();

/**
 * Looks up members' display names: their server nickname, else their global name, else their username.
 * Members who have left are left out.
 *
 * @param rest - The Discord REST client.
 * @param guildId - The guild.
 * @param userIds - The members.
 * @param now - The current time; injectable for tests.
 * @returns User ID to display name.
 */
export async function memberNames(
  rest: REST,
  guildId: string,
  userIds: Iterable<string>,
  now: number = Date.now(),
): Promise<Record<string, string>> {
  const unique = [...new Set(userIds)].slice(0, MaxNameLookups);
  const entries = await Promise.all(
    unique.map(async (userId): Promise<[string, string | undefined]> => {
      const key = `${guildId}:${userId}`;
      const cached = cache.get(key);
      if (cached && cached.expires > now) return [userId, cached.name];

      let name: string | undefined;
      try {
        const member = (await rest.get(Routes.guildMember(guildId, userId))) as APIGuildMember;
        name = member.nick ?? member.user.global_name ?? member.user.username;
      } catch {
        name = undefined;
      }
      cache.set(key, { name, expires: now + NameCacheMs });
      return [userId, name];
    }),
  );
  return Object.fromEntries(entries.filter((entry): entry is [string, string] => entry[1] !== undefined));
}

/** Forgets every cached name; for tests. */
export function clearMemberNames(): void {
  cache.clear();
}
