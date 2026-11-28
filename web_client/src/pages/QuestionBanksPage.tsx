import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { LayersIcon, PlusIcon, SearchIcon, SettingsIcon, Trash2Icon } from "lucide-react";
import { useDeleteQuestionBank, useGuildConfig, useGuilds, useQuestionBank, useQuestionBankNames } from "@/api/hooks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
import { GuildAvatar } from "@/components/GuildAvatar";
import { CardSkeletons } from "@/pages/GuildsPage";
import { seedGradient } from "@/lib/quiz";

/** A server's question banks, with search, quick stats, and create and delete. */
export function QuestionBanksPage() {
  const { guildId = "" } = useParams<{ guildId: string }>();
  const navigate = useNavigate();
  const { data: guilds } = useGuilds();
  const guild = guilds?.find((g) => g.id === guildId);
  const { data: bankNames, isLoading, error } = useQuestionBankNames(guildId);
  const deleteMutation = useDeleteQuestionBank(guildId);
  const [query, setQuery] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");

  const filtered = useMemo(
    () => (bankNames ?? []).filter((name) => name.toLowerCase().includes(query.trim().toLowerCase())),
    [bankNames, query],
  );
  const nameTaken = bankNames?.some((name) => name.toLowerCase() === newName.trim().toLowerCase()) ?? false;

  const createBank = (): void => {
    const name = newName.trim();
    if (!name || nameTaken) return;
    setCreating(false);
    setNewName("");
    void navigate(`/guilds/${guildId}/banks/__new__?name=${encodeURIComponent(name)}`);
  };

  return (
    <div>
      <PageHeader
        crumbs={[{ label: "Servers", to: "/" }, { label: guild?.name ?? "Server" }]}
        leading={guild && <GuildAvatar guild={guild} size="lg" />}
        title="Question banks"
        subtitle={bankNames ? `${bankNames.length} ${bankNames.length === 1 ? "bank" : "banks"} ready to play` : undefined}
        actions={
          <>
            <Button variant="tonal" onClick={() => void navigate(`/guilds/${guildId}/settings`)}>
              <SettingsIcon />
              Server settings
            </Button>
            <Button onClick={() => setCreating(true)}>
              <PlusIcon />
              New bank
            </Button>
          </>
        }
      />

      <div className="px-6 py-8 lg:px-10">
        {bankNames && bankNames.length > 0 && (
          <div className="relative mb-6 max-w-md">
            <SearchIcon className="absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search banks"
              className="h-11 rounded-full bg-surface-low pl-10"
              aria-label="Search banks"
            />
          </div>
        )}

        {isLoading && <CardSkeletons count={6} />}
        {error && <p className="text-destructive">Could not load question banks: {error.message}</p>}

        {bankNames?.length === 0 && (
          <EmptyState
            illustration="empty-banks"
            title="Start your first quiz"
            action={
              <Button size="lg" onClick={() => setCreating(true)}>
                <PlusIcon />
                Create a question bank
              </Button>
            }
          >
            A question bank holds the questions for a quiz. You can split it into rounds and start it in Discord with
            /start_quiz.
          </EmptyState>
        )}

        {filtered.length > 0 && (
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((name) => (
              <BankCard key={name} guildId={guildId} name={name} onDelete={() => setDeleteTarget(name)} />
            ))}
          </div>
        )}

        {bankNames && bankNames.length > 0 && filtered.length === 0 && (
          <p className="text-muted-foreground">No banks match &quot;{query}&quot;.</p>
        )}
      </div>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="rounded-[1.75rem]">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl">New question bank</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createBank();
            }}
            className="grid gap-2"
          >
            <label htmlFor="newBankName" className="text-sm font-medium">
              Name
            </label>
            <Input
              id="newBankName"
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Friday night trivia"
              className="h-11 rounded-xl"
            />
            <p className={nameTaken ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
              {nameTaken ? "A bank with this name already exists." : "Players never see this; it's how you pick the bank."}
            </p>
            <DialogFooter className="mt-2">
              <Button type="button" variant="ghost" onClick={() => setCreating(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!newName.trim() || nameTaken}>
                Create and add questions
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete &quot;{deleteTarget}&quot;?</AlertDialogTitle>
            <AlertDialogDescription>
              This deletes the bank and all its questions. It can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const target = deleteTarget;
                if (!target) return;
                setDeleteTarget(null);
                deleteMutation.mutate(target, {
                  onSuccess: () => toast.success(`Deleted ${target}`),
                  onError: (e) => toast.error(`Could not delete ${target}: ${e.message}`),
                });
              }}
            >
              Delete bank
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/**
 * A bank's card: its name, question and round counts, and a quick delete.
 *
 * @param props - The guild, bank name and delete handler.
 * @returns The card.
 */
function BankCard({ guildId, name, onDelete }: { guildId: string; name: string; onDelete: () => void }) {
  const { data: bank } = useQuestionBank(guildId, name);
  const { data: config } = useGuildConfig(guildId, name);
  const questionCount = bank?.questions.length;
  const roundCount = config?.rounds?.length ?? 0;
  const withImages = bank?.questions.filter((q) => q.imagePartitionKey).length ?? 0;

  return (
    <div className="lift group relative overflow-hidden rounded-[1.75rem] border bg-card">
      <Link to={`/guilds/${guildId}/banks/${encodeURIComponent(name)}`} className="block p-5">
        <div className="mb-4 flex items-center gap-3">
          <div
            className="grid size-12 place-items-center rounded-2xl font-display text-xl font-bold text-white shadow-md"
            style={{ background: seedGradient(name) }}
          >
            {name.charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="truncate font-display text-lg font-semibold">{name}</div>
            <div className="text-sm text-muted-foreground">
              {questionCount === undefined ? "Loading…" : `${questionCount} ${questionCount === 1 ? "question" : "questions"}`}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-secondary-foreground">
            <LayersIcon className="size-3.5" />
            {roundCount === 0 ? "One round" : `${roundCount} rounds`}
          </span>
          {withImages > 0 && (
            <span className="rounded-full bg-spark/20 px-2.5 py-1 text-spark-foreground dark:text-spark">
              {withImages} with pictures
            </span>
          )}
        </div>
      </Link>
      <button
        type="button"
        onClick={onDelete}
        className="absolute right-3 top-3 grid size-9 place-items-center rounded-full text-muted-foreground opacity-0 transition hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100"
        aria-label={`Delete ${name}`}
        title="Delete bank"
      >
        <Trash2Icon className="size-4" />
      </button>
    </div>
  );
}
