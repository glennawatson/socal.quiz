import { REST } from "@discordjs/rest";
import { type APIGuildMember, PermissionFlagsBits, Routes } from "discord-api-types/v10";
import type { GuildQuizConfigStorage } from "./guildQuizConfigStorage.ts";

/** The role the bot creates for quizmasters when a guild has not chosen one. */
export const QuizMasterRoleName = "Quiz Master";

/** Roles from before the quizmaster role was configurable, still honoured when no role is set. */
const LegacyRoleNames = new Set([QuizMasterRoleName, "QuizMaster", "QuizAdmin"]);

/** The parts of a guild member the access check reads. */
export interface MemberAccess {
  /** The member's role IDs. */
  roles: readonly string[];
  /** The member's computed permissions as a bitfield string, when Discord supplies it. */
  permissions?: string | undefined;
  /** Whether the member owns the guild. */
  isOwner?: boolean | undefined;
}

/**
 * Checks a permissions bitfield for Manage Server or Administrator.
 *
 * @param permissions - The bitfield string Discord sends.
 * @returns Whether the permissions let the member manage the guild.
 */
export function canManageGuild(permissions: string | undefined): boolean {
  if (!permissions) {
    return false;
  }

  const bits = BigInt(permissions);
  return (bits & (PermissionFlagsBits.ManageGuild | PermissionFlagsBits.Administrator)) !== 0n;
}

/**
 * Decides who may run quizzes and edit questions: the guild owner, anyone with Manage Server,
 * and members of the guild's quizmaster role.
 */
export class QuizMasterAccess {
  private readonly configStorage: GuildQuizConfigStorage;
  private readonly rest: REST;

  /**
   * @param configStorage - Where the guild's quizmaster role is configured.
   * @param rest - The Discord REST client, used to look up members and roles.
   */
  public constructor(configStorage: GuildQuizConfigStorage, rest: REST) {
    this.configStorage = configStorage;
    this.rest = rest;
  }

  /**
   * Finds the guild's quizmaster role: the configured one, or a role with a known quizmaster name.
   *
   * @param guildId - The guild.
   * @returns The role ID, or `undefined` if the guild has none.
   */
  public async getRoleId(guildId: string): Promise<string | undefined> {
    const config = await this.configStorage.getEffectiveConfig(guildId);
    if (config.quizMasterRoleId) {
      return config.quizMasterRoleId;
    }

    try {
      const roles = (await this.rest.get(Routes.guildRoles(guildId))) as { id: string; name: string }[];
      return roles.find((role) => LegacyRoleNames.has(role.name))?.id;
    } catch (error) {
      console.error(`Could not list roles for guild ${guildId}: ${String(error)}`);
      return undefined;
    }
  }

  /**
   * Checks whether a member may run quizzes and edit questions.
   *
   * @param guildId - The guild.
   * @param member - The member's roles, permissions and ownership.
   * @returns Whether the member is a quizmaster.
   */
  public async isQuizMaster(guildId: string, member: MemberAccess): Promise<boolean> {
    if (member.isOwner === true || canManageGuild(member.permissions)) {
      return true;
    }

    const roleId = await this.getRoleId(guildId);
    return roleId !== undefined && member.roles.includes(roleId);
  }

  /**
   * Looks a user up in the guild and checks whether they are a quizmaster.
   * Used by the web editor, where only the user's ID is known.
   *
   * @param guildId - The guild.
   * @param userId - The user.
   * @param fromUserGuilds - What the user's own guild list says about them in this guild.
   * @returns Whether the user is a quizmaster.
   */
  public async isUserQuizMaster(
    guildId: string,
    userId: string,
    fromUserGuilds: Omit<MemberAccess, "roles">,
  ): Promise<boolean> {
    if (fromUserGuilds.isOwner === true || canManageGuild(fromUserGuilds.permissions)) {
      return true;
    }

    try {
      const member = (await this.rest.get(Routes.guildMember(guildId, userId))) as APIGuildMember;
      return await this.isQuizMaster(guildId, { roles: member.roles });
    } catch (error) {
      console.error(`Could not look up member ${userId} in guild ${guildId}: ${String(error)}`);
      return false;
    }
  }
}
