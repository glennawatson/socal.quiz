import { NextQuestionCommand } from "./nextQuestionCommand.ts";
import { AddQuestionToBankCommand } from "./addQuestionToBankCommand.ts";
import { DeleteQuestionFromBankCommand } from "./deleteQuestionFromBankCommand.ts";
import { StopQuizCommand } from "./stopQuizCommand.ts";
import { StartQuizCommand } from "./startQuizCommand.ts";
import { DeleteQuestionBankCommand } from "./deleteQuestionBankCommand.ts";
import type {
  IComponentHandlerCommand,
  IDiscordCommand,
  IModalHandlerCommand,
} from "./discordCommand.interfaces.ts";
import { ExtendTimeCommand, PauseQuizCommand, ResumeQuizCommand } from "./quizControlCommands.ts";
import { LeaderboardCommand, StatsCommand } from "./leaderboardCommands.ts";
import { PracticeCommand } from "./practiceCommand.ts";
import type { PlayerStatsStorage } from "../../util/playerStatsStorage.ts";
import {
  type APIInteraction,
  type APIInteractionResponse,
  InteractionResponseType,
  InteractionType,
  MessageFlags,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
  Routes,
} from "discord-api-types/v10";
import { createHash } from "node:crypto";
import { isChatInputApplicationCommandInteraction } from "discord-api-types/utils";
import { REST } from "@discordjs/rest";
import { createEphemeralResponse } from "../../util/interactionHelpers.ts";
import { EditQuestionCommand } from "./editQuestionCommand.ts";
import type { IQuestionStorage } from "../../util/IQuestionStorage.interfaces.ts";
import { QuizManagerFactoryManager } from "../quizManagerFactoryManager.ts";
import { canManageGuild, type QuizMasterAccess } from "../../util/quizMasterAccess.ts";
import type { GuildQuizConfigStorage } from "../../util/guildQuizConfigStorage.ts";
import { SkipRoundCommand } from "./skipRoundCommand.ts";
import { SetQuizMasterRoleCommand } from "./setQuizMasterRoleCommand.ts";
import { WebEditorCommand } from "./webEditorCommand.ts";
import { AdjustPlayerCommand, AdjustStatsCommand, ResetStatsCommand, VoidGameCommand } from "./maintenanceCommands.ts";
import type { GameHistoryStorage } from "../../util/gameHistoryStorage.ts";

/** Registers and routes Discord slash commands and modal submissions, enforcing quizmaster permissions. */
export class CommandManager {
  private readonly commands: Map<string, IDiscordCommand>;

  private readonly quizStateManager: QuizManagerFactoryManager;
  private readonly questionStorage: IQuestionStorage;
  private readonly clientId: string;
  private readonly rest: REST;
  private readonly quizMasterAccess: QuizMasterAccess;
  private readonly configStorage: GuildQuizConfigStorage;
  private readonly playerStats: PlayerStatsStorage | undefined;
  private readonly webClientUrl: string | undefined;
  private readonly gameHistory: GameHistoryStorage | undefined;

  /**
   * @param quizStateManager - The factory manager for quiz instances.
   * @param questionStorage - The storage interface for managing questions.
   * @param clientId - The Discord application client ID.
   * @param rest - The Discord REST client.
   * @param quizMasterAccess - Decides who counts as a quizmaster.
   * @param configStorage - The guild quiz config, where the quizmaster role is saved.
   * @param playerStats - Player stats, for /leaderboard and /stats.
   * @param webClientUrl - Where the website is hosted, for /web_editor.
   * @param gameHistory - Finished games, for /void_game.
   */
  constructor(
    quizStateManager: QuizManagerFactoryManager,
    questionStorage: IQuestionStorage,
    clientId: string,
    rest: REST,
    quizMasterAccess: QuizMasterAccess,
    configStorage: GuildQuizConfigStorage,
    playerStats?: PlayerStatsStorage,
    webClientUrl?: string,
    gameHistory?: GameHistoryStorage,
  ) {
    this.playerStats = playerStats;
    this.webClientUrl = webClientUrl;
    this.gameHistory = gameHistory;
    this.quizStateManager = quizStateManager;
    this.questionStorage = questionStorage;
    this.clientId = clientId;
    this.rest = rest;
    this.quizMasterAccess = quizMasterAccess;
    this.configStorage = configStorage;
    this.commands = new Map();
    // Every worker needs the commands to route interactions, not just the one that first registered them.
    this.loadDefaultCommands();
  }

  /** Commands only quizmasters may use: running quizzes and editing questions. */
  private static readonly quizMasterCommands = new Set([
    "add_question_to_bank",
    "edit_question",
    "delete_question_from_bank",
    "delete_question_bank",
    "start_quiz",
    "stop_quiz",
    "next_question",
    "skip_round",
    "extend_time",
    "pause_quiz",
    "resume_quiz",
    "web_editor",
    "adjust_player",
    "adjust_stats",
    "reset_stats",
    "void_game",
  ]);

  /** Commands only members with Manage Server may use. */
  private static readonly managerCommands = new Set(["set_quizmaster_role"]);

  /**
   * Checks whether the invoking member may use the command.
   *
   * @param interaction - The incoming Discord interaction.
   * @param commandName - The name of the command being invoked.
   * @returns An ephemeral error response if denied, or null if permitted.
   */
  private async checkPermission(
    interaction: APIInteraction,
    commandName: string,
  ): Promise<APIInteractionResponse | null> {
    const member = interaction.member;
    const guildId = interaction.guild_id;

    if (CommandManager.managerCommands.has(commandName)) {
      return canManageGuild(member?.permissions)
        ? null
        : createEphemeralResponse("You need the Manage Server permission to use this command.");
    }

    if (!CommandManager.quizMasterCommands.has(commandName)) {
      return null;
    }

    if (canManageGuild(member?.permissions)) {
      return null;
    }

    if (member && guildId && (await this.quizMasterAccess.isQuizMaster(guildId, member))) {
      return null;
    }

    return createEphemeralResponse(
      "Only quizmasters can use this command. Ask a server manager to give you the quizmaster role.",
    );
  }

  /**
   * Dispatches an incoming Discord interaction to the appropriate command or modal handler.
   *
   * @param interaction - The incoming Discord interaction.
   * @returns A promise that resolves to an interaction response, or null if unhandled.
   */
  public async handleInteraction(
    interaction: APIInteraction,
  ): Promise<APIInteractionResponse | null> {
    if (interaction.type === InteractionType.ModalSubmit) {
      const command = this.findModalCommand(interaction.data.custom_id);

      if (!command) {
        return createEphemeralResponse(
          "could not find modal: " + interaction.data.custom_id,
        );
      }

      // Check against the command, not the custom ID, which can carry extra data after the command name.
      const permissionError = await this.checkPermission(interaction, command.name);
      if (permissionError) {
        return permissionError;
      }

      return await (command as IModalHandlerCommand).handleModalSubmit(
        interaction,
      );
    } else if (
      interaction.type === InteractionType.ApplicationCommand &&
      isChatInputApplicationCommandInteraction(interaction)
    ) {
      const command = this.commands.get(interaction.data.name);

      if (!command) {
        return createEphemeralResponse(
          "could not find command: " + interaction.data.name,
        );
      }

      const permissionError = await this.checkPermission(interaction, interaction.data.name);
      if (permissionError) {
        return permissionError;
      }

      return await command.execute(interaction);
    } else if (interaction.type === InteractionType.MessageComponent) {
      const command = this.findModalCommand(interaction.data.custom_id);
      if (command && "handleComponent" in command) {
        return await (command as IComponentHandlerCommand).handleComponent(interaction);
      }
      return createEphemeralResponse("This button is no longer active.");
    } else if (interaction.type === InteractionType.ApplicationCommandAutocomplete) {
      const commandName = interaction.data.name;
      const command = this.commands.get(commandName);

      if (command?.handleAutocomplete) {
        const data = await command.handleAutocomplete(interaction);
        return {
          type: InteractionResponseType.ApplicationCommandAutocompleteResult,
          data,
        };
      }

      // Default autocomplete: search question bank names for the focused "bankname" option
      const guildId = interaction.guild_id;
      if (guildId) {
        const focused = interaction.data.options.find(
          (opt) => "focused" in opt && opt.focused,
        );
        if (focused?.name === "bankname" && "value" in focused) {
          const bankNames = await this.questionStorage.getQuestionBankNames(guildId);
          const choices = CommandManager.filterBankNames(bankNames, focused.value);
          return {
            type: InteractionResponseType.ApplicationCommandAutocompleteResult,
            data: { choices },
          };
        }
      }

      return {
        type: InteractionResponseType.ApplicationCommandAutocompleteResult,
        data: { choices: [] },
      };
    } else {
      return {
        type: InteractionResponseType.ChannelMessageWithSource,
        data: {
          content: "Unknown command!",
          flags: MessageFlags.Ephemeral,
        },
      };
    }
  }

  /**
   * Adds the built-in quiz commands to this manager, so it can route their interactions.
   */
  private loadDefaultCommands(): void {
    this.registerCommand(new StartQuizCommand(this.quizStateManager));
    this.registerCommand(new StopQuizCommand(this.quizStateManager));
    this.registerCommand(new NextQuestionCommand(this.quizStateManager));
    this.registerCommand(new SkipRoundCommand(this.quizStateManager));
    this.registerCommand(new SetQuizMasterRoleCommand(this.configStorage));
    this.registerCommand(new AddQuestionToBankCommand(this.questionStorage, this.configStorage));
    this.registerCommand(
      new DeleteQuestionFromBankCommand(this.questionStorage),
    );
    this.registerCommand(new DeleteQuestionBankCommand(this.questionStorage));
    this.registerCommand(new EditQuestionCommand(this.questionStorage));
    this.registerCommand(new ExtendTimeCommand(this.quizStateManager));
    this.registerCommand(new PauseQuizCommand(this.quizStateManager));
    this.registerCommand(new ResumeQuizCommand(this.quizStateManager));
    this.registerCommand(new PracticeCommand(this.questionStorage));
    this.registerCommand(new WebEditorCommand(this.webClientUrl));
    this.registerCommand(new AdjustPlayerCommand(this.quizStateManager));
    if (this.playerStats) {
      this.registerCommand(new LeaderboardCommand(this.playerStats));
      this.registerCommand(new StatsCommand(this.playerStats));
      this.registerCommand(new AdjustStatsCommand(this.playerStats));
      this.registerCommand(new ResetStatsCommand(this.playerStats));
      if (this.gameHistory) this.registerCommand(new VoidGameCommand(this.playerStats, this.gameHistory));
    }
  }

  /**
   * The definitions of every command, as Discord expects them.
   *
   * @returns The slash command definitions.
   */
  public commandDefinitions(): RESTPostAPIChatInputApplicationCommandsJSONBody[] {
    return this.commands
      .values()
      .map((command) => command.data().toJSON())
      .toArray();
  }

  /**
   * A short fingerprint of the command definitions, so registration only runs when the commands change.
   *
   * @returns The fingerprint.
   */
  public commandVersion(): string {
    return createHash("sha256").update(JSON.stringify(this.commandDefinitions())).digest("hex").slice(0, 16);
  }

  /**
   * Registers the commands globally, so they appear in every server the bot is in, including servers it joins
   * later. Per-server registration needs an interaction first, which a server without commands can never send.
   *
   * @returns A promise that resolves when Discord has the commands.
   */
  public async registerGlobalCommands(): Promise<void> {
    await this.rest.put(Routes.applicationCommands(this.clientId), { body: this.commandDefinitions() });
  }

  /**
   * Removes a server's own copies of the commands, which older versions registered per server and which would
   * otherwise show beside the global ones.
   *
   * @param guildId - The server.
   * @returns A promise that resolves when the server's commands are removed.
   */
  public async clearGuildCommands(guildId: string): Promise<void> {
    await this.rest.put(Routes.applicationGuildCommands(this.clientId, guildId), { body: [] });
  }

  /**
   * Finds the command that owns a modal. A modal's custom ID is the command name, optionally followed by
   * an underscore and data the command needs (such as `edit_question_{questionId}_{bankName}`).
   *
   * @param customId - The submitted modal's custom ID.
   * @returns The command, or undefined if none matches.
   */
  private findModalCommand(customId: string): IDiscordCommand | undefined {
    const exact = this.commands.get(customId);
    if (exact) {
      return exact;
    }

    // Prefer the longest name, so a command whose name extends another's still wins.
    return this.commands
      .values()
      .filter((command) => customId.startsWith(`${command.name}_`))
      .reduce<IDiscordCommand | undefined>(
        (best, command) => (!best || command.name.length > best.name.length ? command : best),
        undefined,
      );
  }

  /**
   * Adds a command to the internal registry, keyed by its name.
   *
   * @param command - The command to register.
   */
  public registerCommand(command: IDiscordCommand): void {
    this.commands.set(command.name, command);
  }

  /**
   * Filters a list of bank names by a partial query string, returning up to 25 autocomplete choices.
   *
   * @param bankNames - The full list of available bank names.
   * @param query - The partial query to filter by (case-insensitive). May be null/undefined.
   * @returns An array of autocomplete choice objects with name and value fields.
   */
  public static filterBankNames(
    bankNames: string[],
    query: string | number | boolean | null | undefined,
  ): { name: string; value: string }[] {
    const normalizedQuery = String(query ?? "").toLowerCase();
    return bankNames
      .filter((name) => name.toLowerCase().includes(normalizedQuery))
      .slice(0, 25)
      .map((name) => ({ name, value: name }));
  }
}
