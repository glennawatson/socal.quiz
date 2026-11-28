import type { Guild } from "@/api/questionService";
import { seedGradient } from "@/lib/quiz";
import { cn } from "@/lib/utils";

const Sizes = {
  sm: "size-7 rounded-lg text-xs",
  md: "size-11 rounded-xl text-base",
  lg: "size-16 rounded-2xl text-2xl",
} as const;

/**
 * Shows a server's Discord icon, or its initial on a colour picked from its ID.
 *
 * @param props - The server and the avatar size.
 * @returns The avatar.
 */
export function GuildAvatar({ guild, size = "md" }: { guild: Guild; size?: keyof typeof Sizes }) {
  if (guild.icon) {
    return (
      <img
        src={`https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png?size=128`}
        alt=""
        className={cn("shrink-0 object-cover", Sizes[size])}
      />
    );
  }

  return (
    <div
      className={cn("grid shrink-0 place-items-center font-display font-bold text-white", Sizes[size])}
      style={{ background: seedGradient(guild.id) }}
    >
      {guild.name.charAt(0).toUpperCase()}
    </div>
  );
}
