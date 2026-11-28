import { useMemo, useState } from "react";
import { useParams } from "react-router";
import { CalendarIcon, FlameIcon, TrophyIcon, UsersIcon } from "lucide-react";
import type { GameRecord, QuestionStatView } from "@shared/index";
import { useGameHistory, useGuilds, useLeaderboard } from "@/api/hooks";
import { PageHeader } from "@/components/PageHeader";
import { GuildAvatar } from "@/components/GuildAvatar";
import { EmptyState } from "@/components/EmptyState";
import { cn } from "@/lib/utils";

const Periods = [
  { value: "week", label: "This week" },
  { value: "month", label: "This month" },
  { value: "all", label: "All time" },
] as const;

const Medals = ["🥇", "🥈", "🥉"] as const;

/**
 * Shows a player's name, or a short placeholder for someone who has left.
 *
 * @param names - Known names.
 * @param userId - The player.
 * @returns The name.
 */
function nameOf(names: Record<string, string>, userId: string): string {
  return names[userId] ?? `Player ${userId.slice(-4)}`;
}

/**
 * Finds the questions players found hardest across games: lowest share right, with enough answers to count.
 *
 * @param games - The games.
 * @returns Up to eight questions, hardest first.
 */
export function hardestQuestions(games: readonly GameRecord[]): (QuestionStatView & { rate: number })[] {
  return Map.groupBy(games.flatMap((g) => g.questionStats), (stat) => stat.questionId)
    .values()
    // Each group has at least one stat, so reduce needs no seed and keeps the question's text from the first.
    .map((stats) => stats.reduce((total, s) => ({ ...total, answered: total.answered + s.answered, correct: total.correct + s.correct })))
    .filter((s) => s.answered >= 3)
    .map((s) => ({ ...s, rate: s.correct / s.answered }))
    .toArray()
    .toSorted((a, b) => a.rate - b.rate)
    .slice(0, 8);
}

/**
 * Past games, the questions players found hardest, and the weekly, monthly and all-time leaderboards.
 */
export function HistoryPage() {
  const { guildId = "" } = useParams<{ guildId: string }>();
  const { data: guilds } = useGuilds();
  const guild = guilds?.find((g) => g.id === guildId);
  const [period, setPeriod] = useState<(typeof Periods)[number]["value"]>("week");
  const { data: history, isLoading } = useGameHistory(guildId);
  const { data: board } = useLeaderboard(guildId, period);
  const games = history?.games ?? [];
  const names = { ...history?.names, ...board?.names };
  const hardest = useMemo(() => hardestQuestions(games), [games]);

  return (
    <div>
      <PageHeader
        crumbs={[
          { label: "Servers", to: "/" },
          { label: guild?.name ?? "Server", to: `/guilds/${guildId}/banks` },
          { label: "History" },
        ]}
        leading={guild && <GuildAvatar guild={guild} size="lg" />}
        title="Results and leaderboards"
        subtitle="Players see the same leaderboards in Discord with /leaderboard, and their own record with /stats."
      />

      <div className="grid gap-6 px-6 py-8 lg:px-10 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="grid content-start gap-6">
          {isLoading ? (
            <div className="h-72 animate-pulse rounded-[2rem] bg-surface-high" />
          ) : games.length === 0 ? (
            <EmptyState illustration="trophy" title="No games yet">
              Finished quizzes show up here with their winners and how each question went.
            </EmptyState>
          ) : (
            <>
              {hardest.length > 0 && (
                <section className="rounded-[2rem] bg-surface-low p-5">
                  <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
                    <FlameIcon className="size-5 text-spark" />
                    Hardest questions
                  </h2>
                  <ul className="grid gap-2">
                    {hardest.map((q) => (
                      <li key={q.questionId} className="grid gap-1 rounded-xl bg-card px-3 py-2">
                        <div className="flex items-center gap-3">
                          <span className="min-w-0 flex-1 truncate">{q.question}</span>
                          <span className="font-display font-bold tabular-nums">{Math.round(q.rate * 100)}%</span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-surface-highest">
                          <div className="h-full rounded-full bg-success" style={{ width: `${q.rate * 100}%` }} />
                        </div>
                        <span className="text-xs text-muted-foreground">
                          {q.correct} of {q.answered} answers right
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section className="grid gap-3">
                <h2 className="flex items-center gap-2 text-lg font-semibold">
                  <CalendarIcon className="size-5" />
                  Recent games
                </h2>
                {games.map((game) => {
                  const ranked = Object.entries(game.scores).toSorted((a, b) => b[1] - a[1]).slice(0, 3);
                  const right = game.questionStats.reduce((sum, s) => sum + s.correct, 0);
                  const answered = game.questionStats.reduce((sum, s) => sum + s.answered, 0);
                  return (
                    <article key={game.gameId} className="rounded-[1.75rem] border bg-card p-5 shadow-sm">
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <h3 className="font-display text-xl font-bold">{game.bankName}</h3>
                        <span className="text-sm text-muted-foreground">
                          {new Date(game.endedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                        </span>
                        <span className="ml-auto inline-flex items-center gap-1 text-sm text-muted-foreground">
                          <UsersIcon className="size-4" />
                          {game.playerCount} players · {game.questionStats.length} questions
                          {answered > 0 && ` · ${Math.round((right / answered) * 100)}% right`}
                        </span>
                      </div>
                      {ranked.length > 0 && (
                        <ol className="mt-3 flex flex-wrap gap-2">
                          {ranked.map(([userId, score], index) => (
                            <li key={userId} className="inline-flex items-center gap-2 rounded-full bg-surface-low px-3 py-1 text-sm">
                              {Medals[index]} {nameOf(names, userId)}
                              <span className="font-display font-bold tabular-nums">{score}</span>
                            </li>
                          ))}
                        </ol>
                      )}
                    </article>
                  );
                })}
              </section>
            </>
          )}
        </div>

        <aside className="content-start rounded-[2rem] bg-surface-low p-5">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
            <TrophyIcon className="size-5 text-spark" />
            Leaderboard
          </h2>
          <div className="mb-4 flex rounded-full bg-surface-high p-1" role="tablist" aria-label="Leaderboard period">
            {Periods.map((p) => (
              <button
                key={p.value}
                type="button"
                role="tab"
                aria-selected={period === p.value}
                onClick={() => setPeriod(p.value)}
                className={cn(
                  "flex-1 rounded-full px-3 py-1.5 text-sm font-medium transition",
                  period === p.value ? "bg-card shadow-sm" : "text-muted-foreground",
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
          {!board || board.entries.length === 0 ? (
            <p className="text-sm text-muted-foreground">No scores for this period yet.</p>
          ) : (
            <ol className="grid gap-1.5">
              {board.entries.map((entry, index) => (
                <li key={entry.userId} className="flex items-center gap-3 rounded-xl bg-card px-3 py-2">
                  <span className="w-6 text-center font-display font-bold">{Medals[index] ?? index + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{nameOf(names, entry.userId)}</div>
                    <div className="text-xs text-muted-foreground">
                      {entry.wins} wins · {entry.games} games
                      {entry.answered > 0 && ` · ${Math.round((entry.correct / entry.answered) * 100)}% right`}
                    </div>
                  </div>
                  <span className="font-display font-bold tabular-nums">{entry.points}</span>
                </li>
              ))}
            </ol>
          )}
        </aside>
      </div>
    </div>
  );
}
