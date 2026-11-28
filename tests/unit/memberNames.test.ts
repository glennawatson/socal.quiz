import { beforeEach, describe, expect, it, vi } from "vitest";
import type { REST } from "@discordjs/rest";
import { Routes } from "discord-api-types/v10";
import { clearMemberNames, MaxNameLookups, memberNames, NameCacheMs } from "../../src/util/memberNames.ts";

describe("memberNames", () => {
  beforeEach(() => clearMemberNames());

  const rest = (members: Record<string, object>) =>
    ({
      get: vi.fn(async (route: string) => {
        const member = Object.entries(members).find(([id]) => route === Routes.guildMember("g", id))?.[1];
        if (!member) throw new Error("Unknown Member");
        return member;
      }),
    }) as unknown as REST;

  it("prefers the nickname, then the global name, then the username, and skips members who left", async () => {
    const client = rest({
      a: { nick: "Nick", user: { username: "a", global_name: "Global" } },
      b: { nick: null, user: { username: "b", global_name: "Bee" } },
      c: { user: { username: "sea", global_name: null } },
    });
    expect(await memberNames(client, "g", ["a", "b", "c", "gone", "a"])).toEqual({ a: "Nick", b: "Bee", c: "sea" });
    expect(client.get).toHaveBeenCalledTimes(4);
  });

  it("reuses names for ten minutes, including members who left", async () => {
    const client = rest({ a: { user: { username: "a" } } });
    await memberNames(client, "g", ["a", "gone"], 0);
    await memberNames(client, "g", ["a", "gone"], NameCacheMs - 1);
    expect(client.get).toHaveBeenCalledTimes(2);
    await memberNames(client, "g", ["a"], NameCacheMs + 1);
    expect(client.get).toHaveBeenCalledTimes(3);
  });

  it("looks up a limited number per request", async () => {
    const client = rest({});
    await memberNames(client, "g", Array.from({ length: MaxNameLookups + 10 }, (_, i) => `u${i}`));
    expect(client.get).toHaveBeenCalledTimes(MaxNameLookups);
  });
});
