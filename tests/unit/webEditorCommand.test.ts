import { describe, expect, it } from "vitest";
import { ApplicationCommandOptionType, ButtonStyle, MessageFlags } from "discord-api-types/v10";
import { WebEditorCommand, webConsoleLinks } from "../../src/handlers/actions/webEditorCommand.ts";

const interaction = (bankName?: string, inGuild = true) =>
  ({
    guild_id: inGuild ? "123" : undefined,
    channel: { id: "c" },
    data: {
      name: "web_editor",
      options: bankName ? [{ name: "bankname", type: ApplicationCommandOptionType.String, value: bankName }] : [],
    },
  }) as never;

describe("webConsoleLinks", () => {
  it("links the guild's banks, control room and settings, with or without a trailing slash", () => {
    for (const base of ["https://quiz.example", "https://quiz.example/"]) {
      expect(webConsoleLinks(base, "123", undefined)).toEqual({
        editor: "https://quiz.example/guilds/123/banks",
        live: "https://quiz.example/guilds/123/live",
        settings: "https://quiz.example/guilds/123/settings",
      });
    }
  });

  it("opens a named bank, escaping its name", () => {
    expect(webConsoleLinks("https://quiz.example", "123", "Pop & Rock/80s").editor).toBe(
      "https://quiz.example/guilds/123/banks/Pop%20%26%20Rock%2F80s",
    );
  });

  it("falls back to the bank list when the link would pass Discord's 512 character limit", () => {
    expect(webConsoleLinks("https://quiz.example", "123", "x".repeat(600)).editor).toBe(
      "https://quiz.example/guilds/123/banks",
    );
  });
});

describe("WebEditorCommand", () => {
  it("is registered as web_editor with an optional bank picker", () => {
    const json = new WebEditorCommand("https://quiz.example").data().toJSON();
    expect(json.name).toBe("web_editor");
    expect(json.options).toEqual([expect.objectContaining({ name: "bankname", required: false, autocomplete: true })]);
  });

  it("replies privately with link buttons, opening the named bank", async () => {
    const response = await new WebEditorCommand("https://quiz.example").execute(interaction("Movies"));

    expect(response).toMatchObject({
      data: {
        flags: MessageFlags.Ephemeral,
        allowed_mentions: { parse: [] },
        components: [
          {
            components: [
              { style: ButtonStyle.Link, label: "Edit this bank", url: "https://quiz.example/guilds/123/banks/Movies" },
              { style: ButtonStyle.Link, label: "Control room", url: "https://quiz.example/guilds/123/live" },
              { style: ButtonStyle.Link, label: "Settings", url: "https://quiz.example/guilds/123/settings" },
            ],
          },
        ],
      },
    });
  });

  it("links the list of banks when no bank is named", async () => {
    const response = await new WebEditorCommand("https://quiz.example").execute(interaction());
    expect(JSON.stringify(response)).toContain('"label":"Edit question banks","url":"https://quiz.example/guilds/123/banks"');
  });

  it("explains when the website's address is not set up", async () => {
    const response = await new WebEditorCommand(undefined).execute(interaction());
    expect(JSON.stringify(response)).toContain("WEB_CLIENT_URL");
  });

  it("needs a guild", async () => {
    const response = await new WebEditorCommand("https://quiz.example").execute(interaction(undefined, false));
    expect(JSON.stringify(response)).toContain("guild id");
  });
});
