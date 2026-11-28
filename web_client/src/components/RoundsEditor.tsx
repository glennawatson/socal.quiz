import { useState, type DragEvent } from "react";
import { ClockIcon, LayersIcon, PlusIcon, ShuffleIcon, Trash2Icon, TriangleAlertIcon, XIcon } from "lucide-react";
import type { QuizRoundConfig } from "@shared/index";
import { Button } from "@/components/ui/button";
import { IllustrationImage } from "@/components/EmptyState";
import { type DraftQuestion, roundColour } from "@/lib/quiz";
import { cn } from "@/lib/utils";

interface RoundsEditorProps {
  /** The bank's questions, in bank order. */
  questions: DraftQuestion[];
  /** The rounds being edited. */
  rounds: QuizRoundConfig[];
  /** Called with the new rounds after every change. */
  onChange: (rounds: QuizRoundConfig[]) => void;
}

/**
 * Plans a bank's rounds as lanes: drag questions between lanes or tap to add them, name each round and set
 * its time. With no rounds the whole bank plays as one round.
 *
 * @param props - The questions, the rounds, and the change handler.
 * @returns The rounds board.
 */
export function RoundsEditor({ questions, rounds, onChange }: RoundsEditorProps) {
  const [dragged, setDragged] = useState<string | null>(null);
  const [overLane, setOverLane] = useState<number | "pool" | null>(null);
  const [targetLane, setTargetLane] = useState(0);
  const byId = new Map(questions.map((q, index) => [q.questionId, { question: q, number: index + 1 }]));
  const assigned = new Set(rounds.flatMap((r) => r.questionIds));
  const pool = questions.filter((q) => !assigned.has(q.questionId));

  const update = (index: number, change: Partial<QuizRoundConfig>): void => {
    onChange(rounds.map((round, i) => (i === index ? { ...round, ...change } : round)));
  };

  /** Moves a question into a lane (or out of every lane for the pool), keeping bank order within the lane. */
  const place = (questionId: string, lane: number | "pool"): void => {
    onChange(
      rounds.map((round, index) => {
        const without = round.questionIds.filter((id) => id !== questionId);
        if (index !== lane) return { ...round, questionIds: without };
        const ids = new Set([...without, questionId]);
        return { ...round, questionIds: questions.map((q) => q.questionId).filter((id) => ids.has(id)) };
      }),
    );
  };

  const addRound = (): void => {
    onChange([...rounds, { name: `Round ${rounds.length + 1}`, questionIds: [] }]);
    setTargetLane(rounds.length);
  };

  const splitEvenly = (count: number): void => {
    const size = Math.ceil(questions.length / count);
    onChange(
      Array.from({ length: count }, (_, index) => ({
        name: rounds[index]?.name ?? `Round ${index + 1}`,
        questionTimeMs: rounds[index]?.questionTimeMs,
        pointsMultiplier: rounds[index]?.pointsMultiplier,
        questionIds: questions.slice(index * size, (index + 1) * size).map((q) => q.questionId),
      })),
    );
  };

  const dropProps = (lane: number | "pool") => ({
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      setOverLane(lane);
    },
    onDragLeave: () => setOverLane((current) => (current === lane ? null : current)),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      if (dragged) place(dragged, lane);
      setDragged(null);
      setOverLane(null);
    },
  });

  const chip = (questionId: string, lane: number | "pool") => {
    const entry = byId.get(questionId);
    if (!entry) return null;
    return (
      <div
        key={questionId}
        draggable
        onDragStart={() => setDragged(questionId)}
        onDragEnd={() => setDragged(null)}
        className={cn(
          "group flex cursor-grab items-center gap-2 rounded-xl border bg-card px-2.5 py-2 text-sm shadow-sm transition active:cursor-grabbing",
          dragged === questionId && "opacity-40",
        )}
      >
        <span className="grid size-6 shrink-0 place-items-center rounded-lg bg-surface-highest font-display text-xs font-bold">
          {entry.number}
        </span>
        <span className="min-w-0 flex-1 truncate">{entry.question.question || "Untitled question"}</span>
        {lane === "pool" ? (
          rounds.length > 0 && (
            <button
              type="button"
              onClick={() => place(questionId, Math.min(targetLane, rounds.length - 1))}
              className="grid size-6 place-items-center rounded-full text-muted-foreground opacity-0 transition hover:bg-primary/10 hover:text-primary group-hover:opacity-100 focus-visible:opacity-100"
              aria-label={`Add to round ${Math.min(targetLane, rounds.length - 1) + 1}`}
            >
              <PlusIcon className="size-3.5" />
            </button>
          )
        ) : (
          <button
            type="button"
            onClick={() => place(questionId, "pool")}
            className="grid size-6 place-items-center rounded-full text-muted-foreground opacity-0 transition hover:bg-destructive/10 hover:text-destructive group-hover:opacity-100 focus-visible:opacity-100"
            aria-label="Remove from this round"
          >
            <XIcon className="size-3.5" />
          </button>
        )}
      </div>
    );
  };

  if (rounds.length === 0) {
    return (
      <div className="dot-floor flex flex-col items-center rounded-[2rem] border border-dashed bg-surface-low px-6 py-12 text-center">
        <IllustrationImage name="trophy" className="mb-4 size-40 drop-shadow-xl" />
        <h2 className="text-2xl font-bold">Play it in rounds</h2>
        <p className="mt-2 max-w-md text-muted-foreground">
          Right now the whole bank plays as one round. Split it into rounds to give each its own name and time, with
          scores totalled after every round.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {[2, 3, 4].map((count) => (
            <Button key={count} variant="tonal" onClick={() => splitEvenly(count)} disabled={questions.length < count}>
              <ShuffleIcon />
              Split into {count}
            </Button>
          ))}
          <Button onClick={addRound}>
            <PlusIcon />
            Add a round
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm text-muted-foreground">
          Drag questions between rounds, or tap <PlusIcon className="inline size-3.5" /> to add one to the highlighted
          round. Rounds play left to right.
        </p>
        {[2, 3, 4].map((count) => (
          <Button key={count} size="sm" variant="ghost" onClick={() => splitEvenly(count)} disabled={questions.length < count}>
            <ShuffleIcon />
            Even {count}
          </Button>
        ))}
        <Button size="sm" variant="tonal" onClick={addRound}>
          <PlusIcon />
          Add round
        </Button>
      </div>

      <div className="flex gap-4 overflow-x-auto pb-2">
        {rounds.map((round, index) => {
          const seconds = round.questionTimeMs === undefined ? "" : String(Math.round(round.questionTimeMs / 1000));
          return (
            <section
              key={index}
              {...dropProps(index)}
              onClick={() => setTargetLane(index)}
              className={cn(
                "flex w-80 shrink-0 flex-col overflow-hidden rounded-[1.75rem] border-2 bg-surface-low transition",
                targetLane === index ? "border-primary/50" : "border-transparent",
                overLane === index && "border-primary bg-primary/5",
              )}
            >
              <div className="h-2" style={{ background: roundColour(index) }} />
              <div className="grid gap-3 p-4">
                <div className="flex items-center gap-2">
                  <span
                    className="grid size-8 shrink-0 place-items-center rounded-xl font-display text-sm font-bold text-white"
                    style={{ background: roundColour(index) }}
                  >
                    {index + 1}
                  </span>
                  <input
                    value={round.name}
                    onChange={(e) => update(index, { name: e.target.value })}
                    aria-label={`Round ${index + 1} name`}
                    className="h-9 min-w-0 flex-1 rounded-lg bg-transparent px-2 font-display text-lg font-semibold outline-none hover:bg-card focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-ring/50"
                  />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onChange(rounds.filter((_, i) => i !== index));
                      setTargetLane(0);
                    }}
                    className="grid size-8 place-items-center rounded-full text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive"
                    aria-label={`Delete round ${index + 1}`}
                  >
                    <Trash2Icon className="size-4" />
                  </button>
                </div>
                <label className="flex items-center gap-2 rounded-xl bg-card px-3 py-2 text-sm">
                  <ClockIcon className="size-4 text-muted-foreground" />
                  <input
                    type="number"
                    min={5}
                    max={600}
                    value={seconds}
                    placeholder="Each question's own"
                    onChange={(e) =>
                      update(index, {
                        questionTimeMs: e.target.value === "" ? undefined : Number(e.target.value) * 1000,
                      })
                    }
                    className="w-full min-w-0 bg-transparent outline-none placeholder:text-muted-foreground/70"
                    aria-label={`Seconds per question in round ${index + 1}`}
                  />
                  <span className="text-muted-foreground">sec</span>
                </label>
                <div className="flex items-center gap-1 rounded-xl bg-card p-1 text-sm" role="radiogroup" aria-label={`Points in round ${index + 1}`}>
                  <span className="px-2 text-muted-foreground">Points</span>
                  {[1, 2, 3].map((multiplier) => {
                    const selected = (round.pointsMultiplier ?? 1) === multiplier;
                    return (
                      <button
                        key={multiplier}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => update(index, { pointsMultiplier: multiplier === 1 ? undefined : multiplier })}
                        className={cn(
                          "flex-1 rounded-lg py-1 font-display font-bold transition",
                          selected ? "bg-primary text-primary-foreground" : "hover:bg-accent",
                        )}
                      >
                        ×{multiplier}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex min-h-40 flex-1 flex-col gap-2 px-4 pb-4">
                {round.questionIds.map((id) => chip(id, index))}
                {round.questionIds.length === 0 && (
                  <div className="grid flex-1 place-items-center rounded-xl border-2 border-dashed p-4 text-center text-sm text-muted-foreground">
                    Drop questions here
                  </div>
                )}
              </div>
              <div className="border-t px-4 py-2 text-xs text-muted-foreground">
                {round.questionIds.length} {round.questionIds.length === 1 ? "question" : "questions"}
              </div>
            </section>
          );
        })}
      </div>

      <section
        {...dropProps("pool")}
        className={cn(
          "rounded-[1.75rem] border-2 border-dashed p-4 transition",
          overLane === "pool" ? "border-primary bg-primary/5" : "border-border",
        )}
      >
        <div className="mb-3 flex items-center gap-2">
          <LayersIcon className="size-4 text-muted-foreground" />
          <h3 className="font-semibold">Not in a round</h3>
          <span className="text-sm text-muted-foreground">({pool.length})</span>
        </div>
        {pool.length === 0 ? (
          <p className="text-sm text-muted-foreground">Every question is in a round.</p>
        ) : (
          <>
            <p className="mb-3 flex items-center gap-1.5 text-sm text-spark-foreground dark:text-spark">
              <TriangleAlertIcon className="size-4" />
              These questions won&apos;t be played until you add them to a round.
            </p>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{pool.map((q) => chip(q.questionId, "pool"))}</div>
          </>
        )}
      </section>
    </div>
  );
}
