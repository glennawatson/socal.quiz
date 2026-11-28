import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import {
  ArrowLeftIcon,
  BracesIcon,
  DownloadCloudIcon,
  EyeIcon,
  KeyboardIcon,
  LayersIcon,
  ListChecksIcon,
  PlusIcon,
  SaveIcon,
  SheetIcon,
  UploadIcon,
} from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { downloadText, questionsToCsv, questionsToJson } from "@/lib/transfer";
import type { GuildQuizConfig, QuizRoundConfig } from "@shared/index";
import { defaultQuizConfig } from "@shared/index";
import {
  useDeleteQuestionBank,
  useGuildConfig,
  useQuestionBank,
  useUpsertGuildConfig,
  useUpsertQuestionBank,
} from "@/api/hooks";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/EmptyState";
import { QuestionList } from "@/components/QuestionList";
import { QuestionEditor } from "@/components/QuestionEditor";
import { DiscordPreview } from "@/components/DiscordPreview";
import { RoundsEditor } from "@/components/RoundsEditor";
import { QuickImportDialog } from "@/components/QuickImportDialog";
import {
  bankTags,
  type DraftQuestion,
  duplicateQuestion,
  moveItem,
  newQuestion,
  questionIssues,
  toRequestQuestion,
} from "@/lib/quiz";
import { cn } from "@/lib/utils";

type Tab = "questions" | "rounds";

/**
 * The question bank studio: write and reorder questions, add pictures, see the Discord preview, and plan rounds.
 * Changes stay local until saved; leaving with unsaved changes asks first.
 */
export function EditQuestionBankPage() {
  const { guildId = "", bankName: routeName = "" } = useParams<{ guildId: string; bankName: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const isNew = routeName === "__new__";

  const { data: savedBank, isLoading, isFetching: bankFetching, error } = useQuestionBank(guildId, isNew ? "" : routeName);
  const { data: savedConfig, isFetching: configFetching } = useGuildConfig(guildId, isNew ? "" : routeName);
  const { data: guildConfig } = useGuildConfig(guildId, "default");
  const upsertBank = useUpsertQuestionBank(guildId);
  const upsertConfig = useUpsertGuildConfig(guildId);
  const deleteBank = useDeleteQuestionBank(guildId);

  const [name, setName] = useState(() => (isNew ? (searchParams.get("name") ?? "") : routeName));
  const [questions, setQuestions] = useState<DraftQuestion[]>(() => (isNew ? [newQuestion()] : []));
  const [rounds, setRounds] = useState<QuizRoundConfig[]>([]);
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const [tab, setTab] = useState<Tab>("questions");
  const [importing, setImporting] = useState(false);
  const [showPreview, setShowPreview] = useState(true);
  const [loadedFor, setLoadedFor] = useState<string | null>(isNew ? "__new__" : null);
  // What was last loaded or saved; a new bank starts unsaved.
  const [snapshot, setSnapshot] = useState<string | null>(isNew ? "" : null);
  const saving = upsertBank.isPending || upsertConfig.isPending || deleteBank.isPending;

  // Load the saved bank and its rounds once both have arrived (the config is null when the bank has none).
  // Waiting out any refetch means a reload after saving uses the saved data, not the copy cached before it.
  useEffect(() => {
    if (isNew || loadedFor === routeName || !savedBank || savedConfig === undefined) return;
    if (bankFetching || configFetching) return;
    const loaded: DraftQuestion[] = savedBank.questions;
    const loadedRounds = savedConfig?.rounds ?? [];
    setName(savedBank.name);
    setQuestions(loaded);
    setRounds(loadedRounds);
    setSelectedId((current) => (loaded.some((q) => q.questionId === current) ? current : loaded[0]?.questionId));
    setSnapshot(JSON.stringify({ name: savedBank.name, questions: loaded, rounds: loadedRounds }));
    setLoadedFor(routeName);
  }, [isNew, loadedFor, routeName, savedBank, savedConfig, bankFetching, configFetching]);

  const current = useMemo(() => JSON.stringify({ name, questions, rounds }), [name, questions, rounds]);
  const dirty = snapshot !== null && current !== snapshot;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const selectedIndex = questions.findIndex((q) => q.questionId === selectedId);
  const selected = questions[selectedIndex] ?? questions[0];
  const selectedNumber = selected ? questions.indexOf(selected) + 1 : 0;
  const roundIndexById = useMemo(
    () => new Map(rounds.flatMap((round, index) => round.questionIds.map((id) => [id, index] as const))),
    [rounds],
  );
  const problemCount = questions.filter((q) => questionIssues(q).length > 0).length;
  const knownTags = useMemo(() => bankTags(questions).map((t) => t.tag), [questions]);
  const fileStem = (name.trim() || "questions").replace(/[^\w-]+/g, "-").toLowerCase();
  // A new question copies the last one's time, or takes the bank's or server's default question time.
  const lastTime =
    questions.at(-1)?.questionShowTimeMs ??
    savedConfig?.defaultQuestionShowTimeMs ??
    guildConfig?.defaultQuestionShowTimeMs ??
    defaultQuizConfig.defaultQuestionShowTimeMs;

  const updateQuestion = useCallback((updated: DraftQuestion) => {
    setQuestions((all) => all.map((q) => (q.questionId === updated.questionId ? updated : q)));
  }, []);

  const addQuestion = useCallback(() => {
    const created = newQuestion(lastTime);
    setQuestions((all) => [...all, created]);
    setSelectedId(created.questionId);
    setTab("questions");
  }, [lastTime]);

  const duplicate = useCallback((question: DraftQuestion) => {
    const copy = duplicateQuestion(question);
    setQuestions((all) => {
      const index = all.findIndex((q) => q.questionId === question.questionId);
      return [...all.slice(0, index + 1), copy, ...all.slice(index + 1)];
    });
    setSelectedId(copy.questionId);
    toast.success("Question duplicated");
  }, []);

  const remove = useCallback(
    (question: DraftQuestion) => {
      const index = questions.findIndex((q) => q.questionId === question.questionId);
      const neighbour = questions[index + 1] ?? questions[index - 1];
      setQuestions((all) => all.filter((q) => q.questionId !== question.questionId));
      setSelectedId(neighbour?.questionId);
      toast("Question deleted", {
        description: question.question || "Untitled question",
        action: {
          label: "Undo",
          onClick: () => {
            setQuestions((all) => [...all.slice(0, index), question, ...all.slice(index)]);
            setSelectedId(question.questionId);
          },
        },
      });
    },
    [questions],
  );

  const save = useCallback(async () => {
    const bankName = name.trim();
    if (!bankName) {
      toast.error("Give the bank a name before saving.");
      return;
    }
    const firstProblem = questions.findIndex((q) => questionIssues(q).length > 0);
    if (firstProblem >= 0) {
      const problem = questions[firstProblem];
      setTab("questions");
      setSelectedId(problem?.questionId);
      toast.error(`Question ${firstProblem + 1} isn't ready`, { description: problem ? questionIssues(problem)[0] : undefined });
      return;
    }

    // Rounds can still mention questions deleted since they were planned.
    const ids = new Set(questions.map((q) => q.questionId));
    const cleanRounds = rounds.map((round) => ({ ...round, questionIds: round.questionIds.filter((id) => ids.has(id)) }));
    const config: GuildQuizConfig = { ...savedConfig, guildId, scope: bankName, rounds: cleanRounds };

    try {
      const renaming = isNew || bankName !== routeName;
      await upsertBank.mutateAsync({
        guildId,
        name: bankName,
        questions: questions.map(toRequestQuestion),
        // Saving with the loaded version fails if the bank changed meanwhile, such as from Discord. A new or renamed
        // bank has no version yet.
        etag: renaming ? undefined : savedBank?.etag,
      });
      await upsertConfig.mutateAsync(config);
      const renamed = !isNew && bankName !== routeName;
      if (renamed) {
        await deleteBank.mutateAsync(routeName);
      }

      toast.success(`Saved ${bankName}`, {
        description: `${questions.length} ${questions.length === 1 ? "question" : "questions"}${
          cleanRounds.length > 0 ? ` in ${cleanRounds.length} rounds` : ""
        }. Start it in Discord with /start_quiz.`,
      });
      // Reload from the server, so newly uploaded pictures come back as stored images.
      setSnapshot(current);
      setLoadedFor(null);
      if (bankName !== routeName) {
        void navigate(`/guilds/${guildId}/banks/${encodeURIComponent(bankName)}`, { replace: true });
      }
    } catch (e) {
      toast.error("Couldn't save the bank", { description: e instanceof Error ? e.message : String(e) });
    }
  }, [name, questions, rounds, savedConfig, savedBank, guildId, isNew, routeName, current, upsertBank, upsertConfig, deleteBank, navigate]);

  // Keyboard shortcuts: Ctrl/Cmd+S saves; Alt+N adds; Alt+Up/Down moves between questions; Alt+D duplicates.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void save();
        return;
      }
      if (!event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === "n") {
        event.preventDefault();
        addQuestion();
      } else if (key === "d" && selected) {
        event.preventDefault();
        duplicate(selected);
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const next = questions[selectedIndex + (event.key === "ArrowDown" ? 1 : -1)];
        if (next) setSelectedId(next.questionId);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save, addQuestion, duplicate, selected, questions, selectedIndex]);

  if (!isNew && error) {
    return (
      <div className="p-10">
        <EmptyState
          illustration="empty-banks"
          title="We couldn't open this bank"
          action={
            <Button onClick={() => void navigate(`/guilds/${guildId}/banks`)}>
              <ArrowLeftIcon />
              Back to banks
            </Button>
          }
        >
          {error.message}
        </EmptyState>
      </div>
    );
  }

  // Only the first load shows placeholders; reloading after a save keeps the editor on screen.
  if (!isNew && (isLoading || (loadedFor !== routeName && questions.length === 0))) {
    return (
      <div className="grid gap-4 p-10 lg:grid-cols-[20rem_1fr]">
        <div className="h-96 animate-pulse rounded-[1.75rem] bg-surface-high" />
        <div className="h-96 animate-pulse rounded-[1.75rem] bg-surface-high" />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-10 border-b bg-background/85 px-4 py-3 backdrop-blur lg:px-8">
        <div className="flex flex-wrap items-center gap-3">
          <Link
            to={`/guilds/${guildId}/banks`}
            className="grid size-10 place-items-center rounded-full text-muted-foreground transition hover:bg-accent hover:text-foreground"
            aria-label="Back to question banks"
          >
            <ArrowLeftIcon className="size-5" />
          </Link>
          <div className="min-w-0 flex-1">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Name this bank"
              aria-label="Bank name"
              className="w-full min-w-0 rounded-lg bg-transparent px-1 font-display text-2xl font-bold outline-none hover:bg-surface-low focus-visible:bg-surface-low"
            />
            <div className="flex items-center gap-3 px-1 text-xs text-muted-foreground">
              <span>
                {questions.length} {questions.length === 1 ? "question" : "questions"}
              </span>
              <span>{rounds.length === 0 ? "One round" : `${rounds.length} rounds`}</span>
              {dirty ? (
                <span className="inline-flex items-center gap-1 font-medium text-spark-foreground dark:text-spark">
                  <span className="size-1.5 rounded-full bg-spark" />
                  Unsaved changes
                </span>
              ) : (
                <span className="text-success">All changes saved</span>
              )}
            </div>
          </div>

          <div className="flex rounded-full bg-surface-high p-1" role="tablist" aria-label="Editor view">
            {(
              [
                ["questions", "Questions", ListChecksIcon],
                ["rounds", "Rounds", LayersIcon],
              ] as const
            ).map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={tab === value}
                onClick={() => setTab(value)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-medium transition",
                  tab === value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-4" />
                {label}
              </button>
            ))}
          </div>

          <Button variant="tonal" onClick={() => setImporting(true)}>
            <DownloadCloudIcon />
            Import
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" disabled={questions.length === 0} />}>
              <UploadIcon />
              Export
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => downloadText(`${fileStem}.csv`, questionsToCsv(questions), "text/csv")}>
                <SheetIcon />
                Spreadsheet (.csv)
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => downloadText(`${fileStem}.json`, questionsToJson(name.trim(), questions), "application/json")}
              >
                <BracesIcon />
                JSON
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button onClick={() => void save()} disabled={saving || (!dirty && !isNew)} title="Save (Ctrl+S)">
            <SaveIcon />
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      </header>

      <div className="flex-1 px-4 py-6 lg:px-8">
        {tab === "rounds" ? (
          <RoundsEditor questions={questions} rounds={rounds} onChange={setRounds} />
        ) : questions.length === 0 ? (
          <EmptyState
            illustration="empty-questions"
            title="No questions yet"
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button size="lg" onClick={addQuestion}>
                  <PlusIcon />
                  Write a question
                </Button>
                <Button size="lg" variant="tonal" onClick={() => setImporting(true)}>
                  <DownloadCloudIcon />
                  Import questions
                </Button>
              </div>
            }
          >
            Write questions one at a time, paste a list, load a spreadsheet, or pull ready-made trivia from Open Trivia DB.
          </EmptyState>
        ) : (
          <div
            className={cn(
              "grid gap-6 lg:grid-cols-[19rem_minmax(0,1fr)]",
              showPreview && "2xl:grid-cols-[19rem_minmax(0,1fr)_25rem]",
            )}
          >
            <aside className="lg:sticky lg:top-24 lg:h-[calc(100vh-8rem)]">
              <QuestionList
                questions={questions}
                selectedId={selected?.questionId}
                onSelect={setSelectedId}
                onMove={(from, to) => setQuestions((all) => moveItem(all, from, to))}
                onAdd={addQuestion}
                roundOf={(id) => roundIndexById.get(id)}
              />
            </aside>

            <section className="min-w-0 rounded-[2rem] border bg-card p-5 shadow-sm lg:p-7">
              {selected && (
                <QuestionEditor
                  key={selected.questionId}
                  question={selected}
                  number={selectedNumber}
                  knownTags={knownTags}
                  onChange={updateQuestion}
                  onDuplicate={() => duplicate(selected)}
                  onDelete={() => remove(selected)}
                />
              )}
            </section>

            {selected && (
              <aside className={cn("hidden 2xl:block", !showPreview && "2xl:hidden")}>
                <div className="sticky top-24 grid gap-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-lg font-semibold">What players see</h2>
                    <button
                      type="button"
                      onClick={() => setShowPreview(false)}
                      className="rounded-full px-2 py-1 text-xs text-muted-foreground hover:bg-accent"
                    >
                      Hide
                    </button>
                  </div>
                  <DiscordPreview
                    question={selected}
                    label={
                      roundIndexById.has(selected.questionId)
                        ? `Round ${(roundIndexById.get(selected.questionId) ?? 0) + 1} · Question`
                        : "Quiz Question"
                    }
                  />
                </div>
              </aside>
            )}
          </div>
        )}
      </div>

      <footer className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t px-4 py-3 text-xs text-muted-foreground lg:px-8">
        <span className="inline-flex items-center gap-1.5">
          <KeyboardIcon className="size-4" />
          Shortcuts
        </span>
        <span>
          <kbd className="rounded bg-muted px-1.5">Ctrl+S</kbd> save
        </span>
        <span>
          <kbd className="rounded bg-muted px-1.5">Alt+N</kbd> new question
        </span>
        <span>
          <kbd className="rounded bg-muted px-1.5">Alt+↑↓</kbd> move between questions
        </span>
        <span>
          <kbd className="rounded bg-muted px-1.5">Alt+D</kbd> duplicate
        </span>
        {problemCount > 0 && (
          <span className="ml-auto text-spark-foreground dark:text-spark">
            {problemCount} {problemCount === 1 ? "question needs" : "questions need"} attention before saving
          </span>
        )}
        {!showPreview && (
          <button
            type="button"
            onClick={() => setShowPreview(true)}
            className="ml-auto hidden items-center gap-1 rounded-full px-2 py-1 hover:bg-accent 2xl:inline-flex"
          >
            <EyeIcon className="size-3.5" />
            Show Discord preview
          </button>
        )}
      </footer>

      <QuickImportDialog
        open={importing}
        onOpenChange={setImporting}
        timeMs={lastTime}
        onImport={(imported) => {
          setQuestions((all) => [...all, ...imported]);
          setSelectedId(imported[0]?.questionId);
          setTab("questions");
          toast.success(`Added ${imported.length} ${imported.length === 1 ? "question" : "questions"}`);
        }}
      />
    </div>
  );
}
