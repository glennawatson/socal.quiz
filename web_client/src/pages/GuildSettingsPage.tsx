import { type ReactNode, useEffect, useState } from "react";
import { useParams } from "react-router";
import { toast } from "sonner";
import {
  CalendarClockIcon,
  CrownIcon,
  GaugeIcon,
  HashIcon,
  HeartIcon,
  LanguagesIcon,
  type LucideIcon,
  MessageSquareTextIcon,
  PlusIcon,
  SaveIcon,
  ShieldCheckIcon,
  SparklesIcon,
  SwordsIcon,
  Trash2Icon,
  UsersIcon,
  Volume2Icon,
  ZapIcon,
} from "lucide-react";
import type { GuildQuizConfig, GuildRoleSummary, QuizSchedule, ScoringRules } from "@shared/index";
import { defaultQuizConfig, QuizFormat } from "@shared/index";
import {
  useGuildChannels,
  useGuildConfig,
  useGuildRoles,
  useGuilds,
  useQuestionBankNames,
  useUpsertGuildConfig,
} from "@/api/hooks";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/PageHeader";
import { GuildAvatar } from "@/components/GuildAvatar";
import { cn } from "@/lib/utils";
import { FormatOptions } from "@/lib/quiz";

/** The picture beside each game format. */
const FormatIcons: Record<QuizFormat, LucideIcon> = {
  [QuizFormat.Classic]: SparklesIcon,
  [QuizFormat.LastStanding]: SwordsIcon,
  [QuizFormat.ThreeLives]: HeartIcon,
  [QuizFormat.FastestFinger]: ZapIcon,
};

const Days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const Languages = [
  { value: "", label: "The server's language" },
  { value: "en", label: "English" },
  { value: "es", label: "Español" },
  { value: "fr", label: "Français" },
  { value: "de", label: "Deutsch" },
] as const;

const ScoringOptions: { key: keyof ScoringRules; label: string; detail: string }[] = [
  { key: "speedBonus", label: "Speed bonus", detail: "Faster right answers score more, down to half points at the buzzer." },
  { key: "streakBonus", label: "Streak bonus", detail: "+10 for each answer in a row, up to +50." },
  { key: "confidence", label: "Wagers", detail: "🔥 buttons: half as many points again if right, lose half if wrong." },
  { key: "tieBreaker", label: "Sudden-death tie-breaker", detail: "A tie for first plays one extra question; the fastest right answer wins." },
];

const inputClass = "h-11 rounded-xl border bg-card px-3 outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

/**
 * A settings section with an icon and title.
 *
 * @param props - The icon, title, description and contents.
 * @returns The section.
 */
function Section({ icon, title, description, children }: { icon: ReactNode; title: string; description: string; children: ReactNode }) {
  return (
    <section className="grid gap-4 rounded-[1.75rem] bg-surface-low p-6">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          {icon}
          {title}
        </h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}

/**
 * A switch with a label and explanation.
 *
 * @param props - Whether it is on, the change handler, label and explanation.
 * @returns The switch.
 */
function Toggle({ checked, onChange, label, detail }: { checked: boolean; onChange: (value: boolean) => void; label: string; detail: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex items-start gap-3 rounded-2xl bg-card p-3 text-left transition hover:bg-accent"
    >
      <span className={cn("mt-0.5 flex h-6 w-10 shrink-0 rounded-full p-0.5 transition", checked ? "bg-primary" : "bg-surface-highest")}>
        <span className={cn("size-5 rounded-full bg-white shadow transition", checked && "translate-x-4")} />
      </span>
      <span>
        <span className="block font-medium">{label}</span>
        <span className="block text-sm text-muted-foreground">{detail}</span>
      </span>
    </button>
  );
}

/**
 * A role's colour dot.
 *
 * @param props - The role.
 * @returns The dot.
 */
function RoleDot({ role }: { role: GuildRoleSummary }) {
  return (
    <span
      className="inline-block size-2.5 rounded-full"
      style={{ backgroundColor: role.color ? `#${role.color.toString(16).padStart(6, "0")}` : "var(--muted-foreground)" }}
    />
  );
}

/**
 * Server-wide quiz settings: who runs quizzes, how games play and score, teams, the winner role, schedules and
 * messages between questions. A bank can override some of these.
 */
export function GuildSettingsPage() {
  const { guildId = "" } = useParams<{ guildId: string }>();
  const { data: existing, isLoading } = useGuildConfig(guildId);
  const { data: guildRoles } = useGuildRoles(guildId);
  const { data: channels = [] } = useGuildChannels(guildId);
  const { data: bankNames = [] } = useQuestionBankNames(guildId);
  const { data: guilds } = useGuilds();
  const guild = guilds?.find((g) => g.id === guildId);
  const save = useUpsertGuildConfig(guildId);
  const [config, setConfig] = useState<GuildQuizConfig>({ guildId, scope: "default" });
  const roles = guildRoles?.roles ?? [];

  useEffect(() => {
    if (existing) setConfig(existing);
  }, [existing]);

  const update = (change: Partial<GuildQuizConfig>): void => setConfig((c) => ({ ...c, ...change }));
  const scoring: ScoringRules = { ...defaultQuizConfig.scoring, ...config.scoring };
  const schedules = config.schedules ?? [];
  const messages = config.interQuestionMessages ?? [];
  const updateSchedule = (id: string, change: Partial<QuizSchedule>): void =>
    update({ schedules: schedules.map((s) => (s.scheduleId === id ? { ...s, ...change } : s)) });
  const teamRoleIds = config.teamRoleIds ?? [];

  const handleSave = (): void => {
    save.mutate(
      { ...config, guildId, scope: "default" },
      {
        onSuccess: () => toast.success("Settings saved"),
        onError: (error) => toast.error("Couldn't save the settings", { description: error.message }),
      },
    );
  };

  if (isLoading) {
    return <div className="m-10 h-96 animate-pulse rounded-[1.75rem] bg-surface-high" />;
  }

  return (
    <div>
      <PageHeader
        crumbs={[
          { label: "Servers", to: "/" },
          { label: guild?.name ?? "Server", to: `/guilds/${guildId}/banks` },
          { label: "Settings" },
        ]}
        leading={guild && <GuildAvatar guild={guild} size="lg" />}
        title="Server settings"
        subtitle="How every quiz on this server plays in Discord, unless a bank says otherwise."
        actions={
          <Button onClick={handleSave} disabled={save.isPending}>
            <SaveIcon />
            {save.isPending ? "Saving…" : "Save settings"}
          </Button>
        }
      />

      <div className="grid max-w-4xl gap-6 px-6 py-8 lg:px-10">
        <Section
          icon={<ShieldCheckIcon className="size-5 text-primary" />}
          title="Quizmasters"
          description="Members of this Discord role can start, steer and stop quizzes, and edit question banks here. The server owner and anyone with Manage Server always can."
        >
          <select
            value={config.quizMasterRoleId ?? ""}
            disabled={!guildRoles?.canManageGuild}
            onChange={(e) => update({ quizMasterRoleId: e.target.value || undefined })}
            className={cn(inputClass, "max-w-sm")}
            aria-label="Quizmaster role"
          >
            <option value="">Choose a Discord role</option>
            {roles.map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))}
          </select>
          {guildRoles && !guildRoles.canManageGuild && (
            <p className="text-xs text-muted-foreground">Only the server owner or members with Manage Server can change this.</p>
          )}
        </Section>

        <Section
          icon={<GaugeIcon className="size-5 text-primary" />}
          title="Game play"
          description="The pace and style of a game."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1.5 text-sm font-medium">
              Pace
              <select
                value={config.advanceMode ?? defaultQuizConfig.advanceMode}
                onChange={(e) => update({ advanceMode: e.target.value as GuildQuizConfig["advanceMode"] })}
                className={inputClass}
              >
                <option value="auto">Automatic, on timers</option>
                <option value="manual">The quizmaster moves it on</option>
              </select>
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              <span className="flex items-center gap-1.5">
                <LanguagesIcon className="size-4" />
                Language in Discord
              </span>
              <select value={config.locale ?? ""} onChange={(e) => update({ locale: e.target.value || undefined })} className={inputClass}>
                {Languages.map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              Default seconds per question
              <input
                type="number"
                min={5}
                max={300}
                value={(config.defaultQuestionShowTimeMs ?? defaultQuizConfig.defaultQuestionShowTimeMs) / 1000}
                onChange={(e) => update({ defaultQuestionShowTimeMs: Number(e.target.value) * 1000 })}
                className={inputClass}
              />
              <span className="font-normal text-muted-foreground">
                The time new questions start with. Each question, or a round, can set its own.
              </span>
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              Seconds to show each answer
              <input
                type="number"
                min={1}
                max={60}
                value={(config.summaryDurationMs ?? defaultQuizConfig.summaryDurationMs) / 1000}
                onChange={(e) => update({ summaryDurationMs: Number(e.target.value) * 1000 })}
                className={inputClass}
              />
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {FormatOptions.map((option) => {
              const selected = (config.format ?? QuizFormat.Classic) === option.value;
              const Icon = FormatIcons[option.value];
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => update({ format: option.value })}
                  className={cn(
                    "flex items-start gap-3 rounded-2xl border-2 bg-card p-4 text-left transition",
                    selected ? "border-primary" : "border-transparent hover:bg-accent",
                  )}
                >
                  <Icon className={cn("mt-0.5 size-5", selected ? "text-primary" : "text-muted-foreground")} />
                  <span>
                    <span className="block font-semibold">{option.label}</span>
                    <span className="block text-sm text-muted-foreground">{option.detail}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <Toggle
            checked={config.shuffleAnswers ?? false}
            onChange={(shuffleAnswers) => update({ shuffleAnswers })}
            label="Shuffle the answers"
            detail="Each game shows multiple-choice answers in a new order."
          />
        </Section>

        <Section
          icon={<SparklesIcon className="size-5 text-spark" />}
          title="Scoring"
          description="Each right answer is worth 100 points, times the question's and round's multipliers. Add any of these on top."
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {ScoringOptions.map((option) => (
              <Toggle
                key={option.key}
                checked={scoring[option.key]}
                onChange={(value) => update({ scoring: { ...scoring, [option.key]: value } })}
                label={option.label}
                detail={option.detail}
              />
            ))}
          </div>
        </Section>

        <Section
          icon={<UsersIcon className="size-5 text-primary" />}
          title="Teams and champions"
          description="Pick roles to play as teams: each player counts for the first team role they have, and a team scores its members' average."
        >
          <div className="flex flex-wrap gap-2">
            {roles.map((role) => {
              const selected = teamRoleIds.includes(role.id);
              return (
                <button
                  key={role.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() =>
                    update({ teamRoleIds: selected ? teamRoleIds.filter((id) => id !== role.id) : [...teamRoleIds, role.id] })
                  }
                  className={cn(
                    "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition",
                    selected ? "border-primary bg-primary/10 font-medium text-primary" : "bg-card hover:bg-accent",
                  )}
                >
                  <RoleDot role={role} />
                  {role.name}
                </button>
              );
            })}
          </div>
          <label className="grid max-w-sm gap-1.5 text-sm font-medium">
            <span className="flex items-center gap-1.5">
              <CrownIcon className="size-4 text-spark" />
              Champion role
            </span>
            <select
              value={config.winnerRoleId ?? ""}
              onChange={(e) => update({ winnerRoleId: e.target.value || undefined })}
              disabled={!guildRoles?.canManageGuild}
              className={inputClass}
            >
              <option value="">None</option>
              {roles.map((role) => (
                <option key={role.id} value={role.id}>
                  {role.name}
                </option>
              ))}
            </select>
            <span className="font-normal text-muted-foreground">
              Given to each game's winner and taken from the last one. The bot needs Manage Roles, above this role. Only
              server managers can change it.
            </span>
          </label>
        </Section>

        <Section
          icon={<CalendarClockIcon className="size-5 text-primary" />}
          title="Scheduled quizzes"
          description="Quizzes that start by themselves in a channel, such as a question of the day or a weekly quiz night. Times are in UTC."
        >
          {schedules.map((schedule) => (
            <div key={schedule.scheduleId} className="grid gap-3 rounded-2xl bg-card p-4">
              <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
                <select
                  value={schedule.bankName}
                  onChange={(e) => updateSchedule(schedule.scheduleId, { bankName: e.target.value })}
                  className={inputClass}
                  aria-label="Question bank"
                >
                  {bankNames.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
                <select
                  value={schedule.channelId}
                  onChange={(e) => updateSchedule(schedule.scheduleId, { channelId: e.target.value })}
                  className={inputClass}
                  aria-label="Channel"
                >
                  {channels.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.voice ? "🔊 " : "# "}
                      {c.name}
                      {c.voice ? " (voice chat)" : ""}
                    </option>
                  ))}
                </select>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => update({ schedules: schedules.filter((s) => s.scheduleId !== schedule.scheduleId) })}
                  aria-label="Remove schedule"
                >
                  <Trash2Icon />
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {Days.map((day, index) => {
                  const on = schedule.daysOfWeek.includes(index);
                  return (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        updateSchedule(schedule.scheduleId, {
                          daysOfWeek: on ? schedule.daysOfWeek.filter((d) => d !== index) : [...schedule.daysOfWeek, index].toSorted((a, b) => a - b),
                        })
                      }
                      className={cn(
                        "size-10 rounded-full border text-sm transition",
                        on ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
                      )}
                    >
                      {day.slice(0, 2)}
                    </button>
                  );
                })}
                <input
                  type="time"
                  value={schedule.timeUtc}
                  onChange={(e) => updateSchedule(schedule.scheduleId, { timeUtc: e.target.value })}
                  className={cn(inputClass, "ml-auto")}
                  aria-label="Start time (UTC)"
                />
              </div>
              <div className="flex flex-wrap items-center gap-4 text-sm">
                <label className="flex items-center gap-2">
                  Random questions
                  <input
                    type="number"
                    min={1}
                    value={schedule.questionCount ?? ""}
                    placeholder="All"
                    onChange={(e) => updateSchedule(schedule.scheduleId, { questionCount: e.target.value ? Number(e.target.value) : undefined })}
                    className={cn(inputClass, "w-24")}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => updateSchedule(schedule.scheduleId, { questionCount: 1, daysOfWeek: [0, 1, 2, 3, 4, 5, 6] })}
                  className="rounded-full border border-dashed px-3 py-1 text-muted-foreground hover:border-primary hover:text-primary"
                >
                  Make it a daily question
                </button>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={schedule.createDiscordEvent ?? false}
                    onChange={(e) => updateSchedule(schedule.scheduleId, { createDiscordEvent: e.target.checked })}
                    className="size-4 accent-primary"
                  />
                  Create a Discord event so members get a reminder
                </label>
              </div>
            </div>
          ))}
          <Button
            variant="tonal"
            className="justify-self-start"
            disabled={bankNames.length === 0 || channels.length === 0}
            onClick={() =>
              update({
                schedules: [
                  ...schedules,
                  {
                    scheduleId: crypto.randomUUID(),
                    bankName: bankNames[0] ?? "",
                    channelId: channels[0]?.id ?? "",
                    daysOfWeek: [5],
                    timeUtc: "19:00",
                    createDiscordEvent: true,
                  },
                ],
              })
            }
          >
            <PlusIcon />
            Add a schedule
          </Button>
          <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
            <HashIcon className="size-3.5" /> text channels and <Volume2Icon className="size-3.5" /> voice channels both work. In a voice
            channel the quiz plays in the chat beside the call, and its Discord event points at the call.
          </p>
        </Section>

        <Section
          icon={<MessageSquareTextIcon className="size-5 text-primary" />}
          title="Between questions"
          description="Fun facts or announcements posted between questions, in turn."
        >
          {messages.map((message, index) => (
            <div key={message.messageId} className="grid gap-2 rounded-2xl bg-card p-4">
              <div className="flex items-center justify-between text-sm font-medium">
                Message {index + 1}
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => update({ interQuestionMessages: messages.filter((m) => m.messageId !== message.messageId) })}
                  aria-label={`Remove message ${index + 1}`}
                >
                  <Trash2Icon />
                </Button>
              </div>
              <textarea
                value={message.content}
                onChange={(e) =>
                  update({
                    interQuestionMessages: messages.map((m) => (m.messageId === message.messageId ? { ...m, content: e.target.value } : m)),
                  })
                }
                placeholder="Discord formatting works"
                rows={3}
                className="rounded-xl border bg-surface-low p-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              />
              <input
                value={message.imageUrl ?? ""}
                onChange={(e) =>
                  update({
                    interQuestionMessages: messages.map((m) =>
                      m.messageId === message.messageId ? { ...m, imageUrl: e.target.value || undefined } : m,
                    ),
                  })
                }
                placeholder="Picture link (optional)"
                className={inputClass}
              />
              {message.imageUrl && <img src={message.imageUrl} alt="" className="max-h-24 justify-self-start rounded-lg object-contain" />}
            </div>
          ))}
          <Button
            variant="tonal"
            className="justify-self-start"
            onClick={() => update({ interQuestionMessages: [...messages, { messageId: crypto.randomUUID(), content: "" }] })}
          >
            <PlusIcon />
            Add a message
          </Button>
        </Section>
      </div>
    </div>
  );
}
