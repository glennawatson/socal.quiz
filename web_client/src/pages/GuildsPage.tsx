import { Link } from "react-router";
import { ArrowUpIcon, ChevronRightIcon } from "lucide-react";
import { useGuilds } from "@/api/hooks";
import { useAuth } from "@/auth/AuthProvider";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
import { GuildAvatar } from "@/components/GuildAvatar";
import { seedGradient } from "@/lib/quiz";

/** The home page: the servers the user shares with the quiz bot. */
export function GuildsPage() {
  const { user } = useAuth();
  const { data: guilds, isLoading, error } = useGuilds();

  return (
    <div>
      <PageHeader
        title={user ? `Welcome back, ${user.username}` : "Your servers"}
        subtitle="Pick a server to edit its question banks, rounds and quiz settings."
      />

      <div className="px-6 py-8 lg:px-10">
        {isLoading && <CardSkeletons />}
        {error && <p className="text-destructive">Could not load your servers: {error.message}</p>}

        {guilds?.length === 0 && (
          <EmptyState illustration="empty-servers" title="No servers yet">
            The quiz bot isn&apos;t in any server you can manage. Invite it to your server, then come back here.
          </EmptyState>
        )}

        {guilds && guilds.length > 0 && (
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {guilds.map((guild) => (
              <Link
                key={guild.id}
                to={`/guilds/${guild.id}/banks`}
                className="lift group overflow-hidden rounded-[1.75rem] border bg-card"
              >
                <div className="h-20" style={{ background: seedGradient(guild.id) }} />
                <div className="-mt-8 flex items-end gap-4 px-5 pb-5">
                  <div className="rounded-[1.1rem] bg-card p-1">
                    <GuildAvatar guild={guild} size="lg" />
                  </div>
                  <div className="min-w-0 flex-1 pb-1">
                    <div className="truncate font-display text-lg font-semibold">{guild.name}</div>
                    <div className="text-sm text-muted-foreground">Open question banks</div>
                  </div>
                  <ChevronRightIcon className="mb-2 size-5 text-muted-foreground transition group-hover:translate-x-1 group-hover:text-primary" />
                </div>
              </Link>
            ))}
          </div>
        )}

        {guilds && guilds.length > 0 && (
          <p className="mt-8 flex items-center gap-2 text-sm text-muted-foreground">
            <ArrowUpIcon className="size-4" />
            Servers also live in the sidebar, so you can jump between them any time.
          </p>
        )}
      </div>
    </div>
  );
}

/** Placeholder cards shown while the servers load. */
export function CardSkeletons({ count = 3 }: { count?: number }) {
  return (
    <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="h-36 animate-pulse rounded-[1.75rem] bg-surface-high" />
      ))}
    </div>
  );
}
