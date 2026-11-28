import { Temporal } from "temporal-polyfill";
import type { IDiscordCommand } from "./discordCommand.interfaces.ts";
import { SlashCommandBuilder, type SlashCommandOptionsOnlyBuilder } from "@discordjs/builders";
import {
  type APIChatInputApplicationCommandInteraction,
  type APIInteractionResponse,
  ComponentType,
  InteractionResponseType,
  MessageFlags,
} from "discord-api-types/v10";
import {
  generateErrorResponse,
  generateOptionMissingErrorResponse,
  getOptionValue,
  getUserOptionValue,
} from "../../util/interactionHelpers.ts";
import { AllTime, type PlayerStats, type PlayerStatsStorage, periodsFor } from "../../util/playerStatsStorage.ts";
import { Achievements } from "../achievements.ts";

/** The leaderboard periods players can pick. */
export const LeaderboardPeriod = { AllTime: "all", Month: "month", Week: "week" } as const;

/** Union type of the leaderboard periods. */
export type LeaderboardPeriod = (typeof LeaderboardPeriod)[keyof typeof LeaderboardPeriod];

/**
 * Turns a period choice into the stats period key for now.
 *
 * @param period - The choice.
 * @param now - The current time.
 * @returns The stats period key.
 */
export function periodKey(period: string | undefined, now: Temporal.Instant = Temporal.Now.instant()): string {
  const { month, week } = periodsFor(now);
  if (period === LeaderboardPeriod.Month) return month;
  if (period === LeaderboardPeriod.Week) return week;
  return AllTime;
}

/**
 * Wraps text in a Components V2 reply.
 *
 * @param parts - Markdown blocks.
 * @param ephemeral - Whether only the user sees it.
 * @returns The interaction response.
 */
function containerReply(parts: string[], ephemeral: boolean): APIInteractionResponse {
  return {
    type: InteractionResponseType.ChannelMessageWithSource,
    data: {
      flags: MessageFlags.IsComponentsV2 | (ephemeral ? MessageFlags.Ephemeral : 0),
      components: [
        {
          type: ComponentType.Container,
          accent_color: 0x6d4aff,
          components: parts.map((content) => ({ type: ComponentType.TextDisplay, content })),
        },
      ],
      allowed_mentions: { parse: [] },
    },
  };
}

/**
 * Formats a leaderboard.
 *
 * @param rows - The players, highest first.
 * @returns One line per player.
 */
export function formatLeaderboardRows(rows: PlayerStats[]): string {
  if (rows.length === 0) {
    return "Nobody has played yet. Start a quiz with /start_quiz!";
  }
  const medals = ["🥇", "🥈", "🥉"];
  return rows
    .map((row, index) => {
      const accuracy = row.answered > 0 ? Math.round((row.correct / row.answered) * 100) : 0;
      return `${medals[index] ?? `**${index + 1}.**`} <@${row.userId}> — **${row.points}** pts · ${row.wins} wins · ${accuracy}% right`;
    })
    .join("\n");
}

/** Handles /leaderboard: the server's top players all time, this month or this week. */
export class LeaderboardCommand implements IDiscordCommand {
  private readonly stats: PlayerStatsStorage;

  /**
   * @param stats - The player stats storage.
   */
  constructor(stats: PlayerStatsStorage) {
    this.stats = stats;
  }

  public readonly name = "leaderboard";

  /**
   * Returns the slash command definition.
   *
   * @returns The slash command builder.
   */
  public data(): SlashCommandOptionsOnlyBuilder {
    return new SlashCommandBuilder()
      .setName(this.name)
      .setDescription("Show the server's top quiz players")
      .addStringOption((option) =>
        option
          .setName("period")
          .setDescription("Which leaderboard to show")
          .addChoices(
            { name: "All time", value: LeaderboardPeriod.AllTime },
            { name: "This month", value: LeaderboardPeriod.Month },
            { name: "This week", value: LeaderboardPeriod.Week },
          )
          .setRequired(false),
      );
  }

  /**
   * Posts the leaderboard in the channel.
   *
   * @param interaction - The incoming chat command interaction.
   * @returns The leaderboard message.
   */
  public async execute(interaction: APIChatInputApplicationCommandInteraction): Promise<APIInteractionResponse> {
    try {
      const guildId = interaction.guild_id;
      if (!guildId) return generateOptionMissingErrorResponse("guild id");

      const period = getOptionValue(interaction.data.options, "period");
      const rows = await this.stats.leaderboard(guildId, periodKey(period), 10);
      const title =
        period === LeaderboardPeriod.Month ? "This month" : period === LeaderboardPeriod.Week ? "This week" : "All time";
      return containerReply([`## 🏆 Leaderboard · ${title}`, formatLeaderboardRows(rows)], false);
    } catch (error) {
      return generateErrorResponse(error as Error);
    }
  }
}

/**
 * Formats a player's stats card.
 *
 * @param userId - The player.
 * @param stats - Their all-time stats.
 * @returns The card's blocks.
 */
export function formatStatsCard(userId: string, stats: PlayerStats): string[] {
  const accuracy = stats.answered > 0 ? Math.round((stats.correct / stats.answered) * 100) : 0;
  const earned = Achievements.filter((a) => stats.achievements.includes(a.id));
  const lines = [
    `**${stats.points}** points over **${stats.games}** games`,
    `🏆 ${stats.wins} wins · 🥉 ${stats.podiums} podiums`,
    `✅ ${stats.correct} of ${stats.answered} right (${accuracy}%)`,
    `🔥 Best streak ${stats.bestStreak} · 💯 ${stats.perfectRounds} perfect rounds`,
  ];
  const badges =
    earned.length > 0
      ? earned.map((a) => `${a.emoji} **${a.name}**: ${a.description}`).join("\n")
      : "No achievements yet. Win a quiz to earn your first!";
  return [`## 📊 Quiz stats for <@${userId}>`, lines.join("\n"), `### Achievements (${earned.length}/${Achievements.length})\n${badges}`];
}

/** Handles /stats: a player's all-time totals and achievements. */
export class StatsCommand implements IDiscordCommand {
  private readonly stats: PlayerStatsStorage;

  /**
   * @param stats - The player stats storage.
   */
  constructor(stats: PlayerStatsStorage) {
    this.stats = stats;
  }

  public readonly name = "stats";

  /**
   * Returns the slash command definition.
   *
   * @returns The slash command builder.
   */
  public data(): SlashCommandOptionsOnlyBuilder {
    return new SlashCommandBuilder()
      .setName(this.name)
      .setDescription("Show quiz stats and achievements")
      .addUserOption((option) => option.setName("player").setDescription("Whose stats to show (default you)").setRequired(false));
  }

  /**
   * Shows the stats privately.
   *
   * @param interaction - The incoming chat command interaction.
   * @returns The stats card.
   */
  public async execute(interaction: APIChatInputApplicationCommandInteraction): Promise<APIInteractionResponse> {
    try {
      const guildId = interaction.guild_id;
      const userId = getUserOptionValue(interaction.data.options, "player") ?? interaction.member?.user.id;
      if (!guildId || !userId) return generateOptionMissingErrorResponse("guild id");

      const stats = await this.stats.get(guildId, AllTime, userId);
      return containerReply(formatStatsCard(userId, stats), true);
    } catch (error) {
      return generateErrorResponse(error as Error);
    }
  }
}
