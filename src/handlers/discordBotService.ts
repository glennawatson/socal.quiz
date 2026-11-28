import { CommandManager } from "./actions/commandManager.js";
import {
  type APIInteraction,
  type APIInteractionResponse,
  type APIRole,
  InteractionType,
  Routes,
} from "discord-api-types/v10";
import {
  createEphemeralResponse,
  generateErrorResponse,
} from "../util/interactionHelpers.js";
import { GuildStorage } from "../util/guildStorage.js";
import "../util/mapExtensions.js";
import { QuizManagerFactoryManager } from "./quizManagerFactoryManager.js";
import { REST } from "@discordjs/rest";
import { DefaultConfigScope, type GuildQuizConfigStorage } from "../util/guildQuizConfigStorage.js";
import { QuizMasterRoleName, type QuizMasterAccess } from "../util/quizMasterAccess.js";

const QUIZ_MASTER_ROLE_COLOR = 0x2ecc71; // Green

/** Custom ID prefixes of the buttons on a live question. */
const PlayerButtonPrefixes = ["answer_", "answertext_", "hint_"] as const;

/**
 * Whether an interaction is a player acting on a live question: a question button or the typed-answer form.
 *
 * @param interaction - The incoming interaction.
 * @returns True if the quiz manager should handle it.
 */
export function isPlayerInteraction(interaction: APIInteraction): boolean {
  if (interaction.type === InteractionType.MessageComponent) {
    const id = interaction.data.custom_id;
    return PlayerButtonPrefixes.some((prefix) => id.startsWith(prefix));
  }
  return interaction.type === InteractionType.ModalSubmit && interaction.data.custom_id.startsWith("answermodal_");
}

/**
 * Top-level service that bootstraps a guild (registers commands, sets up the quizmaster role)
 * and routes incoming Discord interactions to the appropriate handler.
 */
export class DiscordBotService {
  private commandManager: CommandManager;

  private readonly guildStorage: GuildStorage;
  private readonly quizManager: QuizManagerFactoryManager;
  private readonly rest: REST;
  private readonly configStorage: GuildQuizConfigStorage;
  private readonly quizMasterAccess: QuizMasterAccess;

  /**
   * @param guildStorage - The storage interface for guild registration data.
   * @param quizManager - The factory manager for quiz instances.
   * @param commandManager - The command manager for handling Discord commands.
   * @param rest - The Discord REST client.
   * @param configStorage - The guild quiz config, where the quizmaster role is saved.
   * @param quizMasterAccess - Finds the guild's quizmaster role.
   */
  constructor(
    guildStorage: GuildStorage,
    quizManager: QuizManagerFactoryManager,
    commandManager: CommandManager,
    rest: REST,
    configStorage: GuildQuizConfigStorage,
    quizMasterAccess: QuizMasterAccess,
  ) {
    this.guildStorage = guildStorage;
    this.quizManager = quizManager;
    this.rest = rest;
    this.commandManager = commandManager;
    this.configStorage = configStorage;
    this.quizMasterAccess = quizMasterAccess;
  }

  /**
   * Registers slash commands, makes sure the guild has a quizmaster role, and marks the guild as registered.
   *
   * @param guildId - The ID of the guild to initialize.
   * @returns A promise that resolves when initialization is complete.
   */
  public async start(guildId: string): Promise<void> {
    await this.commandManager.registerDefaultCommands(guildId);
    await this.ensureQuizMasterRole(guildId);
    await this.guildStorage.markGuildAsRegistered(guildId);
  }

  /**
   * Makes sure the guild has a quizmaster role saved in its config. Keeps a configured role; otherwise
   * adopts an existing role with a quizmaster name, or creates the "Quiz Master" Discord role.
   * Server managers can pick a different role later with /set_quizmaster_role or the web settings.
   *
   * @param guildId - The ID of the guild.
   * @returns A promise that resolves when the role is saved.
   */
  private async ensureQuizMasterRole(guildId: string): Promise<void> {
    try {
      const existingConfig = await this.configStorage.getConfig(guildId, DefaultConfigScope);
      if (existingConfig?.quizMasterRoleId) {
        return;
      }

      let roleId = await this.quizMasterAccess.getRoleId(guildId);
      if (!roleId) {
        const newRole = (await this.rest.post(Routes.guildRoles(guildId), {
          body: {
            name: QuizMasterRoleName,
            color: QUIZ_MASTER_ROLE_COLOR,
            permissions: "0",
            mentionable: false,
            hoist: false,
          },
        })) as APIRole;
        roleId = newRole.id;
        console.log(`Created the ${QuizMasterRoleName} role in guild ${guildId}`);
      }

      await this.configStorage.upsertConfig({
        ...existingConfig,
        guildId,
        scope: DefaultConfigScope,
        quizMasterRoleId: roleId,
      });
    } catch (error) {
      console.error(`Failed to set up the ${QuizMasterRoleName} role: ${String(error)}`);
    }
  }

  /**
   * Routes an incoming Discord interaction to the correct handler:
   * answer button presses go to the quiz manager, all others to the command manager.
   * Lazily registers the guild on first interaction.
   *
   * @param interaction - The incoming Discord interaction.
   * @returns A promise that resolves to an interaction response.
   */
  public async handleInteraction(interaction: APIInteraction): Promise<APIInteractionResponse> {
    try {
      if (!interaction.guild_id) {
        return createEphemeralResponse(
          "This interaction must be performed within a guild.",
        );
      }

      // Register commands for the guild if not already registered
      const isRegistered: boolean = await this.guildStorage.isGuildRegistered(
        interaction.guild_id,
      );
      if (!isRegistered) {
        await this.start(interaction.guild_id);
      }

      // Route what players press during a quiz (answers, wagers, hints, typed answers) to the quiz manager
      if (isPlayerInteraction(interaction)) {
        const quizManager = await this.quizManager.getQuizManager(interaction.guild_id);
        return await quizManager.handlePlayerInteraction(interaction);
      }

      // Delegate all other interactions to the command manager
      const response = await this.commandManager.handleInteraction(interaction);

      if (!response) {
        console.warn(
          "Unknown interaction type or no response from CommandManager.",
        );
        return createEphemeralResponse("Unknown command or interaction type.");
      }

      return response;
    } catch (error) {
      return generateErrorResponse(error as Error);
    }
  }
}
