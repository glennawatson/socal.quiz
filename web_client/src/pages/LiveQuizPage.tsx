import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { toast } from "sonner";
import {
  FastForwardIcon,
  HashIcon,
  MessageCircleIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  RadioIcon,
  SkipForwardIcon,
  SquareIcon,
  TimerIcon,
  UsersIcon,
  Volume2Icon,
} from "lucide-react";
import type { LiveControlAction, LiveQuizView, QuizFormat, StartQuizRequest } from "@shared/index";
import {
  useControlLiveQuiz,
  useGuildChannels,
  useGuilds,
  useLiveQuiz,
  useQuestionBank,
  useQuestionBankNames,
  useStartLiveQuiz,
} from "@/api/hooks";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/PageHeader";
import { GuildAvatar } from "@/components/GuildAvatar";
import { answerStyle, bankTags, FormatOptions } from "@/lib/quiz";
import { cn } from "@/lib/utils";

const Medals = ["🥇", "🥈", "🥉"] as const;

/**
 * Counts down to a moment, once a second.
 *
 * @param endsAt - When it ends, in milliseconds since the epoch.
 * @returns Whole seconds left, or undefined without an end.
 */
function useSecondsLeft(endsAt: number | undefined): number | undefined {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (endsAt === undefined) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [endsAt]);
  return endsAt === undefined ? undefined : Math.max(0, Math.ceil((endsAt - now) / 1000));
}

/**
 * Shows the running quiz and the quizmaster's controls.
 *
 * @param props - The live quiz and the control handler.
 * @returns The panel.
 */
function LivePanel({ live, onControl, busy }: { live: LiveQuizView; onControl: (action: LiveControlAction, seconds?: number) => void; busy: boolean }) {
  const secondsLeft = useSecondsLeft(live.phase === "question" ? live.endsAt : undefined);
  const phaseLabel =
    live.phase === "question" ? "Question open" : live.phase === "paused" ? "Paused" : live.phase === "between" ? "Between questions" : "Finished";

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <section className="rounded-[2rem] border bg-card p-6 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <span
            className={cn(
              "inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-semibold",
              live.phase === "question" && "bg-success/15 text-success",
              live.phase === "paused" && "bg-spark/20 text-spark-foreground dark:text-spark",
              (live.phase === "between" || live.phase === "finished") && "bg-secondary text-secondary-foreground",
            )}
          >
            <span className={cn("size-2 rounded-full bg-current", live.phase === "question" && "animate-pulse")} />
            {phaseLabel}
          </span>
          <span className="text-sm text-muted-foreground">
            {live.bankName} · Round {live.roundIndex + 1} of {live.roundCount}: {live.roundName}
            {live.questionNumber > 0 && ` · Question ${live.questionNumber} of ${live.questionCount}`}
          </span>
          {secondsLeft !== undefined && (
            <span className="ml-auto inline-flex items-center gap-1.5 font-display text-3xl font-bold tabular-nums">
              <TimerIcon className="size-6 text-muted-foreground" />
              {secondsLeft}s
            </span>
          )}
        </div>

        {live.question ? (
          <>
            <h2 className="mt-5 font-display text-3xl font-bold leading-tight">{live.question}</h2>
            {live.answers && live.answers.length > 0 && (
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                {live.answers.map((answer, index) => (
                  <div key={answer.answerId} className="flex items-center gap-3 rounded-2xl bg-surface-low p-2.5">
                    <span className={cn("grid size-9 place-items-center rounded-xl font-display font-bold text-white", answerStyle(index).tile)}>
                      {answer.letter}
                    </span>
                    {answer.text}
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <p className="mt-5 text-muted-foreground">
            {live.phase === "finished" ? "The quiz is over and the results are posted in Discord." : "The answer is being revealed in Discord."}
          </p>
        )}

        <div className="mt-6 flex flex-wrap items-center gap-6 rounded-2xl bg-surface-low px-5 py-4">
          <div>
            <div className="font-display text-3xl font-bold tabular-nums">{live.answered}</div>
            <div className="text-xs text-muted-foreground">answered this question</div>
          </div>
          <div>
            <div className="font-display text-3xl font-bold tabular-nums">{live.players}</div>
            <div className="text-xs text-muted-foreground">players so far</div>
          </div>
          {live.stillIn !== live.players && (
            <div>
              <div className="font-display text-3xl font-bold tabular-nums">{live.stillIn}</div>
              <div className="text-xs text-muted-foreground">still in</div>
            </div>
          )}
        </div>

        {live.phase !== "finished" && (
          <div className="mt-6 flex flex-wrap gap-2">
            {live.phase === "paused" ? (
              <Button size="lg" onClick={() => onControl("resume")} disabled={busy}>
                <PlayIcon />
                Resume
              </Button>
            ) : (
              <Button size="lg" variant="tonal" onClick={() => onControl("pause")} disabled={busy || live.phase !== "question"}>
                <PauseIcon />
                Pause
              </Button>
            )}
            <Button size="lg" variant="tonal" onClick={() => onControl("extend", 15)} disabled={busy || live.phase !== "question"}>
              <PlusIcon />
              15 seconds
            </Button>
            <Button size="lg" onClick={() => onControl("next")} disabled={busy}>
              <SkipForwardIcon />
              {live.phase === "between" ? "Next question" : "Close question"}
            </Button>
            <Button size="lg" variant="ghost" onClick={() => onControl("skipRound")} disabled={busy}>
              <FastForwardIcon />
              Skip round
            </Button>
            <Button size="lg" variant="destructive" className="ml-auto" onClick={() => onControl("stop")} disabled={busy}>
              <SquareIcon />
              Stop quiz
            </Button>
          </div>
        )}
      </section>

      <aside className="rounded-[2rem] bg-surface-low p-5">
        <h3 className="mb-3 flex items-center gap-2 text-lg font-semibold">
          <UsersIcon className="size-5" />
          Leaderboard
        </h3>
        {live.leaders.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nobody has scored yet.</p>
        ) : (
          <ol className="grid gap-1.5">
            {live.leaders.map((leader, index) => (
              <li key={leader.userId} className="flex items-center gap-3 rounded-xl bg-card px-3 py-2">
                <span className="w-6 text-center font-display font-bold">{Medals[index] ?? index + 1}</span>
                <span className="min-w-0 flex-1 truncate">{live.names?.[leader.userId] ?? `Player ${leader.userId.slice(-4)}`}</span>
                <span className="font-display font-bold tabular-nums">{leader.score}</span>
              </li>
            ))}
          </ol>
        )}
      </aside>
    </div>
  );
}

/**
 * The form for starting a quiz in the chosen channel.
 *
 * @param props - The guild, channel and start handler.
 * @returns The form.
 */
function StartQuizForm({ guildId, onStart, busy }: { guildId: string; onStart: (request: Omit<StartQuizRequest, "channelId">) => void; busy: boolean }) {
  const { data: bankNames = [] } = useQuestionBankNames(guildId);
  const [bankName, setBankName] = useState("");
  const [advanceMode, setAdvanceMode] = useState<"auto" | "manual">("auto");
  const [format, setFormat] = useState<QuizFormat | "">("");
  const [count, setCount] = useState("");
  const [tag, setTag] = useState("");
  const [shuffle, setShuffle] = useState(false);
  const { data: bank } = useQuestionBank(guildId, bankName);
  const tags = bank ? bankTags(bank.questions) : [];

  useEffect(() => {
    if (!bankName && bankNames[0]) setBankName(bankNames[0]);
  }, [bankName, bankNames]);

  return (
    <section className="grid max-w-3xl gap-5 rounded-[2rem] border bg-card p-6 shadow-sm">
      <div>
        <h2 className="font-display text-2xl font-bold">Start a quiz</h2>
        <p className="text-sm text-muted-foreground">No quiz is running in this channel. Pick a bank and the bot posts the first round there.</p>
      </div>
      <label className="grid gap-1.5 text-sm font-medium">
        Question bank
        <select value={bankName} onChange={(e) => setBankName(e.target.value)} className="h-11 rounded-xl border bg-surface-low px-3">
          {bankNames.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5 text-sm font-medium">
          Pace
          <div className="flex rounded-xl bg-surface-low p-1" role="radiogroup" aria-label="Pace">
            {(["auto", "manual"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={advanceMode === mode}
                onClick={() => setAdvanceMode(mode)}
                className={cn("flex-1 rounded-lg py-2 transition", advanceMode === mode ? "bg-card shadow-sm" : "text-muted-foreground")}
              >
                {mode === "auto" ? "Automatic" : "I'll move it on"}
              </button>
            ))}
          </div>
        </div>
        <label className="grid gap-1.5 text-sm font-medium">
          Random questions
          <input
            type="number"
            min={1}
            value={count}
            onChange={(e) => setCount(e.target.value)}
            placeholder="All of them"
            className="h-11 rounded-xl border bg-surface-low px-3"
          />
        </label>
      </div>
      <label className="grid gap-1.5 text-sm font-medium">
        Game format
        <select
          value={format}
          onChange={(e) => setFormat(FormatOptions.find((option) => option.value === e.target.value)?.value ?? "")}
          className="h-11 rounded-xl border bg-surface-low px-3"
        >
          <option value="">The server's setting</option>
          {FormatOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}: {option.detail}
            </option>
          ))}
        </select>
      </label>
      {tags.length > 0 && (
        <div className="grid gap-1.5 text-sm font-medium">
          Only questions tagged
          <div className="flex flex-wrap gap-2">
            {[{ tag: "", count: bank?.questions.length ?? 0 }, ...tags].map((t) => (
              <button
                key={t.tag || "all"}
                type="button"
                onClick={() => setTag(t.tag)}
                className={cn(
                  "rounded-full border px-3 py-1 font-normal transition",
                  tag === t.tag ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
                )}
              >
                {t.tag || "Any tag"} <span className="opacity-70">{t.count}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={shuffle} onChange={(e) => setShuffle(e.target.checked)} className="size-4 accent-primary" />
        Shuffle the questions
      </label>
      <Button
        size="lg"
        className="justify-self-start"
        disabled={busy || !bankName}
        onClick={() =>
          onStart({
            bankName,
            advanceMode,
            format: format || undefined,
            count: count === "" ? undefined : Number(count),
            tag: tag || undefined,
            shuffle,
          })
        }
      >
        <PlayIcon />
        {busy ? "Starting…" : "Start in Discord"}
      </Button>
    </section>
  );
}

/**
 * The quizmaster's control room. The game is played in Discord: questions, answer buttons and results appear in the
 * chosen text channel or a voice channel's chat. This page only starts the quiz and steers it.
 */
export function LiveQuizPage() {
  const { guildId = "" } = useParams<{ guildId: string }>();
  const { data: guilds } = useGuilds();
  const guild = guilds?.find((g) => g.id === guildId);
  const { data: channels = [] } = useGuildChannels(guildId);
  const [channelId, setChannelId] = useState(() => localStorage.getItem(`quizChannel:${guildId}`) ?? "");
  const { data: live, isLoading } = useLiveQuiz(guildId, channelId);
  const control = useControlLiveQuiz(guildId);
  const start = useStartLiveQuiz(guildId);
  const channel = channels.find((c) => c.id === channelId);

  useEffect(() => {
    if (channels.length > 0 && !channels.some((c) => c.id === channelId)) setChannelId(channels[0]?.id ?? "");
  }, [channels, channelId]);

  useEffect(() => {
    if (channelId) localStorage.setItem(`quizChannel:${guildId}`, channelId);
  }, [guildId, channelId]);

  const send = (action: LiveControlAction, seconds?: number): void => {
    control.mutate(
      { channelId, action, seconds },
      { onError: (error) => toast.error("The quiz didn't get that", { description: error.message }) },
    );
  };

  return (
    <div>
      <PageHeader
        crumbs={[
          { label: "Servers", to: "/" },
          { label: guild?.name ?? "Server", to: `/guilds/${guildId}/banks` },
          { label: "Live" },
        ]}
        leading={guild && <GuildAvatar guild={guild} size="lg" />}
        title="Control room"
        subtitle="Players answer in Discord, in a text channel or the chat of a voice channel. Steer the game from here or with the slash commands."
      />

      <div className="grid gap-6 px-6 py-8 lg:px-10">
        <div className="flex flex-wrap items-center gap-3">
          <RadioIcon className="size-5 text-primary" />
          <span className="text-sm font-medium">Channel</span>
          <div className="flex flex-wrap gap-2">
            {channels.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setChannelId(c.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition",
                  c.id === channelId ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
                )}
                title={c.voice ? "Played in this voice channel's chat" : undefined}
              >
                {c.voice ? <Volume2Icon className="size-3.5" /> : <HashIcon className="size-3.5" />}
                {c.name}
              </button>
            ))}
          </div>
        </div>
        {channel?.voice && (
          <p className="flex items-center gap-2 rounded-2xl bg-secondary/60 px-4 py-2 text-sm text-secondary-foreground">
            <MessageCircleIcon className="size-4" />
            The quiz posts in the chat beside the call, so people can talk it over while they answer.
          </p>
        )}

        {isLoading || !channelId ? (
          <div className="h-72 animate-pulse rounded-[2rem] bg-surface-high" />
        ) : live ? (
          <LivePanel live={live} onControl={send} busy={control.isPending} />
        ) : (
          <StartQuizForm
            guildId={guildId}
            busy={start.isPending}
            onStart={(request) =>
              start.mutate(
                { ...request, channelId },
                {
                  onSuccess: (message) => toast.success("Quiz started in Discord", { description: message }),
                  onError: (error) => toast.error("Couldn't start the quiz", { description: error.message }),
                },
              )
            }
          />
        )}
      </div>
    </div>
  );
}
