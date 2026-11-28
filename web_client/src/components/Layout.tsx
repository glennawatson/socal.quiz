import { NavLink, Outlet, useParams } from "react-router";
import {
  LibraryIcon,
  LogOutIcon,
  MoonIcon,
  RadioIcon,
  SettingsIcon,
  SparklesIcon,
  SunIcon,
  TrophyIcon,
} from "lucide-react";
import { Toaster } from "sonner";
import { useAuth } from "@/auth/AuthProvider";
import { useGuilds } from "@/api/hooks";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { GuildAvatar } from "@/components/GuildAvatar";

/** The pages for one server. */
const ServerSections = [
  { path: "banks", label: "Question banks", icon: LibraryIcon },
  { path: "live", label: "Control room", icon: RadioIcon },
  { path: "history", label: "Results", icon: TrophyIcon },
  { path: "settings", label: "Settings", icon: SettingsIcon },
] as const;

/** The logo: a small spotlight tile. */
export function Logo({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <div className="relative grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground shadow-md shadow-primary/30">
        <SparklesIcon className="size-5" />
        <span className="absolute -right-1 -top-1 size-3 rounded-full bg-spark ring-2 ring-background" />
      </div>
      <div className="leading-none">
        <div className="font-display text-lg font-bold">Quiz Studio</div>
        <div className="text-[0.7rem] text-muted-foreground">for SoCal Quiz</div>
      </div>
    </div>
  );
}

/** The app frame: a sidebar listing the user's servers, and the page beside it. */
export function Layout() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { data: guilds } = useGuilds();
  const { guildId } = useParams<{ guildId: string }>();

  return (
    <div className="min-h-screen bg-background lg:grid lg:grid-cols-[17rem_1fr]">
      <aside className="sticky top-0 z-20 flex flex-col gap-6 border-b bg-sidebar/90 px-4 py-4 backdrop-blur lg:h-screen lg:border-b-0 lg:border-r lg:py-6">
        <div className="flex items-center justify-between">
          <NavLink to="/">
            <Logo />
          </NavLink>
          <button
            type="button"
            onClick={toggleTheme}
            className="grid size-9 place-items-center rounded-lg text-muted-foreground transition hover:bg-sidebar-accent hover:text-foreground"
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            title={theme === "dark" ? "Light theme" : "Dark theme"}
          >
            {theme === "dark" ? <SunIcon className="size-4" /> : <MoonIcon className="size-4" />}
          </button>
        </div>

        <nav className="hidden min-h-0 flex-1 flex-col gap-1 overflow-y-auto lg:flex" aria-label="Servers">
          <div className="px-2 pb-1 text-[0.7rem] font-semibold uppercase tracking-wider text-muted-foreground">
            Your servers
          </div>
          {guilds?.map((guild) => (
            <div key={guild.id}>
              <NavLink
                to={`/guilds/${guild.id}/banks`}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm transition hover:bg-sidebar-accent",
                  guild.id === guildId && "bg-sidebar-accent font-medium text-sidebar-accent-foreground",
                )}
              >
                <GuildAvatar guild={guild} size="sm" />
                <span className="truncate">{guild.name}</span>
              </NavLink>
              {guild.id === guildId && (
                <div className="ml-6 mt-1 grid gap-0.5 border-l pl-3">
                  {ServerSections.map((section) => (
                    <NavLink
                      key={section.path}
                      to={`/guilds/${guild.id}/${section.path}`}
                      className={({ isActive }) =>
                        cn(
                          "flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-muted-foreground transition hover:bg-sidebar-accent hover:text-foreground",
                          isActive && "bg-sidebar-accent font-medium text-foreground",
                        )
                      }
                    >
                      <section.icon className="size-4" />
                      {section.label}
                    </NavLink>
                  ))}
                </div>
              )}
            </div>
          ))}
          {guilds?.length === 0 && (
            <p className="px-2 text-sm text-muted-foreground">No servers with the quiz bot yet.</p>
          )}
        </nav>

        {user && (
          <div className="hidden items-center gap-3 rounded-xl border bg-card px-3 py-2 lg:flex">
            <div className="grid size-8 place-items-center rounded-full bg-secondary font-display text-sm font-bold text-secondary-foreground">
              {user.username.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{user.username}</div>
              <div className="text-xs text-muted-foreground">Quizmaster</div>
            </div>
            <button
              type="button"
              onClick={logout}
              className="grid size-8 place-items-center rounded-lg text-muted-foreground transition hover:bg-muted hover:text-foreground"
              aria-label="Log out"
              title="Log out"
            >
              <LogOutIcon className="size-4" />
            </button>
          </div>
        )}
      </aside>

      <main className="min-w-0">
        <Outlet />
      </main>

      <Toaster theme={theme} position="bottom-right" richColors closeButton />
    </div>
  );
}
