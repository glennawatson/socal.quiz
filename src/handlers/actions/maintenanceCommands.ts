import { Temporal } from "temporal-polyfill";
import type { IDiscordCommand } from "./discordCommand.interfaces.ts";
import {
  SlashCommandBuilder,
  type SlashCommandIntegerOption,
  type SlashCommandOptionsOnlyBuilder,
} from "@discordjs/builders";
import type {
  APIApplicationCommandAutocompleteInteraction,
  APIChatInputApplicationCommandInteraction,
  APICommandAutocompleteInteractionResponseCallbackData,
  APIInteractionResponse,
} from "discord-api-types/v10";
import {
  createEphemeralResponse,
  generateErrorResponse,
  generateOptionMissingErrorResponse,
  getBooleanOptionValue,
  getIntegerOptionValue,
  getOptionValue,
  getUserOptionValue,
} from "../../util/interactionHelpers.ts";
import type { QuizManagerFactoryManager } from "../quizManagerFactoryManager.ts";
import { CorrectionKind, type PlayerCorrection } from "../playerCorrection.ts";
import type { PlayerStatsStorage } from "../../util/playerStatsStorage.ts";
import type { GameHistoryStorage } from "../../util/gameHistoryStorage.ts";
import type { GameRecord } from "../../../shared/history.interfaces.ts";
import { adjustStats, resetStats, voidGame } from "../statsMaintenance.ts";
import { limitText } from "../quizMessages.ts";

/** The largest number of points one fix can add, take or set. */
const MaxPointsChange = 1_000_000;

/** How many recent games /void_game can choose from. */
const VoidableGames = 100;

/**
 * Describes a fix in the quizmaster's private reply.
 *
 * @param correction - The fix.
 * @returns What changed.
 */
export function describeCorrection(correction: PlayerCorrection): string {
  const player = `<@${correction.userId}>`;
  switch (correction.kind) {
    case CorrectionKind.Add:
      return correction.points >= 0
        ? `Added ${correction.points} points to ${player}'s game total.`
        : `Took ${-correction.points} points off ${player}'s game total.`;
    case CorrectionKind.Set:
      return `Set ${player}'s game total to ${correction.points} points.`;
    case CorrectionKind.Revive:
      return `${player} is back in the game with one life.`;
    case CorrectionKind.Remove:
      return `${player} is out of this game. Their score is gone and the game will not count for them.`;
  }
}

/**
 * Names a game for a quizmaster to pick: its bank and when it ended.
 *
 * @param game - The game.
 * @returns For example "Movies · 2026-11-28 20:00 UTC".
 */
export function gameLabel(game: GameRecord): string {
  const ended = Temporal.Instant.from(game.endedAt).toZonedDateTimeISO("UTC").toPlainDateTime().toString({ smallestUnit: "minute" });
  return limitText(`${game.bankName} · ${ended.replace("T", " ")} UTC`, 100);
}

/** Handles /adjust_player: fixes a player's score or place in the game running in this channel. */
export class AdjustPlayerCommand implements IDiscordCommand {
  private readonly factory: QuizManagerFactoryManager;

  /**
   * @param factory - The factory manager for quiz instances.
   */
  constructor(factory: QuizManagerFactoryManager) {
    this.factory = factory;
  }

  public readonly name = "adjust_player";

  /**
   * Returns the slash command definition.
   *
   * @returns The slash command builder.
   */
  public data(): SlashCommandOptionsOnlyBuilder {
    return new SlashCommandBuilder()
      .setName(this.name)
      .setDescription("Fix a player's score or place in the game running here")
      .addUserOption((option) => option.setName("player").setDescription("The player to fix").setRequired(true))
      .addStringOption((option) =>
        option
          .setName("change")
          .setDescription("What to do")
          .setRequired(true)
          .addChoices(
            { name: "Add points (negative takes them away)", value: CorrectionKind.Add },
            { name: "Set their game total", value: CorrectionKind.Set },
            { name: "Bring them back in after a knockout", value: CorrectionKind.Revive },
            { name: "Remove them from this game", value: CorrectionKind.Remove },
          ),
      )
      .addIntegerOption((option) =>
        option
          .setName("points")
          .setDescription("Points to add, or the total to set")
          .setMinValue(-MaxPointsChange)
          .setMaxValue(MaxPointsChange)
          .setRequired(false),
      );
  }

  /**
   * Sends the fix to the channel's game.
   *
   * @param interaction - The incoming chat command interaction.
   * @returns A private confirmation.
   */
  public async execute(interaction: APIChatInputApplicationCommandInteraction): Promise<APIInteractionResponse> {
    try {
      const guildId = interaction.guild_id;
      const options = interaction.data.options;
      const userId = getUserOptionValue(options, "player");
      const kind = Object.values(CorrectionKind).find((k) => k === getOptionValue(options, "change"));
      if (!guildId || !userId || !kind) return generateOptionMissingErrorResponse("player and change");

      const points = getIntegerOptionValue(options, "points");
      const needsPoints = kind === CorrectionKind.Add || kind === CorrectionKind.Set;
      if (needsPoints && points === undefined) return createEphemeralResponse("Say how many points with the points option.");

      const correction: PlayerCorrection = { userId, kind, points: points ?? 0 };
      const manager = await this.factory.getQuizManager(guildId);
      if (!(await manager.correctPlayer(guildId, interaction.channel.id, correction))) {
        return createEphemeralResponse(
          "No quiz is running in this channel. To fix saved totals, use /adjust_stats, or /void_game to replay a game.",
        );
      }
      return createEphemeralResponse(describeCorrection(correction));
    } catch (error) {
      return generateErrorResponse(error as Error);
    }
  }
}

/** Handles /adjust_stats: adds to or takes from a player's saved leaderboard totals. */
export class AdjustStatsCommand implements IDiscordCommand {
  private readonly stats: PlayerStatsStorage;

  /**
   * @param stats - The player stats storage.
   */
  constructor(stats: PlayerStatsStorage) {
    this.stats = stats;
  }

  public readonly name = "adjust_stats";

  /**
   * Returns the slash command definition.
   *
   * @returns The slash command builder.
   */
  public data(): SlashCommandOptionsOnlyBuilder {
    const amount =
      (name: string, description: string) =>
      (option: SlashCommandIntegerOption): SlashCommandIntegerOption =>
        option.setName(name).setDescription(description).setMinValue(-MaxPointsChange).setMaxValue(MaxPointsChange);
    return new SlashCommandBuilder()
      .setName(this.name)
      .setDescription("Add to or take from a player's leaderboard totals (all time, this month and this week)")
      .addUserOption((option) => option.setName("player").setDescription("The player").setRequired(true))
      .addIntegerOption((option) => amount("points", "Points to add; negative takes them away")(option).setRequired(true))
      .addIntegerOption((option) => amount("wins", "Wins to add or take away")(option).setRequired(false))
      .addIntegerOption((option) => amount("games", "Games to add or take away")(option).setRequired(false));
  }

  /**
   * Changes the totals and shows the new all-time ones.
   *
   * @param interaction - The incoming chat command interaction.
   * @returns A private confirmation.
   */
  public async execute(interaction: APIChatInputApplicationCommandInteraction): Promise<APIInteractionResponse> {
    try {
      const guildId = interaction.guild_id;
      const options = interaction.data.options;
      const userId = getUserOptionValue(options, "player");
      const points = getIntegerOptionValue(options, "points");
      if (!guildId || !userId || points === undefined) return generateOptionMissingErrorResponse("player and points");

      const wins = getIntegerOptionValue(options, "wins") ?? 0;
      const games = getIntegerOptionValue(options, "games") ?? 0;
      const after = await adjustStats(this.stats, guildId, userId, { points, wins, games });
      return createEphemeralResponse(
        `Updated <@${userId}>'s leaderboard totals. All time they now have ${after.points} points, ${after.wins} wins and ${after.games} games.`,
      );
    } catch (error) {
      return generateErrorResponse(error as Error);
    }
  }
}

/** Handles /reset_stats: clears a player's saved totals in every period. */
export class ResetStatsCommand implements IDiscordCommand {
  private readonly stats: PlayerStatsStorage;

  /**
   * @param stats - The player stats storage.
   */
  constructor(stats: PlayerStatsStorage) {
    this.stats = stats;
  }

  public readonly name = "reset_stats";

  /**
   * Returns the slash command definition.
   *
   * @returns The slash command builder.
   */
  public data(): SlashCommandOptionsOnlyBuilder {
    return new SlashCommandBuilder()
      .setName(this.name)
      .setDescription("Clear a player's leaderboard totals and achievements in every period")
      .addUserOption((option) => option.setName("player").setDescription("The player").setRequired(true))
      .addBooleanOption((option) =>
        option.setName("confirm").setDescription("Choose True to clear them; this cannot be undone").setRequired(true),
      );
  }

  /**
   * Clears the totals once confirmed.
   *
   * @param interaction - The incoming chat command interaction.
   * @returns A private confirmation.
   */
  public async execute(interaction: APIChatInputApplicationCommandInteraction): Promise<APIInteractionResponse> {
    try {
      const guildId = interaction.guild_id;
      const options = interaction.data.options;
      const userId = getUserOptionValue(options, "player");
      if (!guildId || !userId) return generateOptionMissingErrorResponse("player");
      if (getBooleanOptionValue(options, "confirm") !== true) {
        return createEphemeralResponse("Nothing was changed. Choose True for confirm to clear the totals.");
      }

      const cleared = await resetStats(this.stats, guildId, userId);
      return createEphemeralResponse(`Cleared <@${userId}>'s totals in ${cleared} leaderboard periods.`);
    } catch (error) {
      return generateErrorResponse(error as Error);
    }
  }
}

/** Handles /void_game: undoes a finished game's effect on the leaderboards, so it can be played again. */
export class VoidGameCommand implements IDiscordCommand {
  private readonly stats: PlayerStatsStorage;
  private readonly history: GameHistoryStorage;

  /**
   * @param stats - The player stats storage.
   * @param history - The game history storage.
   */
  constructor(stats: PlayerStatsStorage, history: GameHistoryStorage) {
    this.stats = stats;
    this.history = history;
  }

  public readonly name = "void_game";

  /**
   * Returns the slash command definition.
   *
   * @returns The slash command builder.
   */
  public data(): SlashCommandOptionsOnlyBuilder {
    return new SlashCommandBuilder()
      .setName(this.name)
      .setDescription("Undo a finished game's points and stats so it can be played again")
      .addStringOption((option) =>
        option.setName("game").setDescription("The game to undo").setRequired(true).setAutocomplete(true),
      );
  }

  /**
   * Suggests the guild's recent games, matching what has been typed.
   *
   * @param interaction - The autocomplete interaction.
   * @returns Up to 25 games, newest first.
   */
  public async handleAutocomplete(
    interaction: APIApplicationCommandAutocompleteInteraction,
  ): Promise<APICommandAutocompleteInteractionResponseCallbackData> {
    const guildId = interaction.guild_id;
    const focused = interaction.data.options.find((o) => "focused" in o && o.focused);
    if (!guildId || !focused || !("value" in focused)) return { choices: [] };
    const typed = String(focused.value).toLowerCase();
    const games = await this.history.list(guildId, VoidableGames);
    const choices = games
      .map((game) => ({ name: gameLabel(game), value: game.gameId }))
      .filter((choice) => choice.name.toLowerCase().includes(typed))
      .slice(0, 25);
    return { choices };
  }

  /**
   * Voids the chosen game.
   *
   * @param interaction - The incoming chat command interaction.
   * @returns A private confirmation.
   */
  public async execute(interaction: APIChatInputApplicationCommandInteraction): Promise<APIInteractionResponse> {
    try {
      const guildId = interaction.guild_id;
      const gameId = getOptionValue(interaction.data.options, "game");
      if (!guildId || !gameId) return generateOptionMissingErrorResponse("game");

      const game = (await this.history.list(guildId, VoidableGames)).find((g) => g.gameId === gameId);
      if (!game) return createEphemeralResponse("That game is not in the recent history. Pick one from the list.");

      const players = await voidGame(this.stats, this.history, game);
      return createEphemeralResponse(
        `Voided ${gameLabel(game)}: took it off ${players} players' totals and out of the history. Achievements stay. Start it again with /start_quiz.`,
      );
    } catch (error) {
      return generateErrorResponse(error as Error);
    }
  }
}
