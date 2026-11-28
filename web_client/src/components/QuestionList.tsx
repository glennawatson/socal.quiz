import { useState } from "react";
import { GripVerticalIcon, PlusIcon, SearchIcon, TriangleAlertIcon } from "lucide-react";
import { type DraftQuestion, questionIssues, roundColour } from "@/lib/quiz";
import { cn } from "@/lib/utils";

interface QuestionListProps {
  questions: DraftQuestion[];
  selectedId: string | undefined;
  onSelect: (questionId: string) => void;
  onMove: (from: number, to: number) => void;
  onAdd: () => void;
  /** The 0-based round each question is in, if any. */
  roundOf: (questionId: string) => number | undefined;
}

/**
 * The bank's questions in play order: search them, drag to reorder, and see at a glance which need attention.
 *
 * @param props - The questions, the selection, and the select, move and add handlers.
 * @returns The list.
 */
export function QuestionList({ questions, selectedId, onSelect, onMove, onAdd, roundOf }: QuestionListProps) {
  const [query, setQuery] = useState("");
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const search = query.trim().toLowerCase();
  const needsWork = questions.filter((q) => questionIssues(q).length > 0).length;

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="relative">
        <SearchIcon className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search questions and answers"
          aria-label="Search questions"
          className="h-10 w-full rounded-full bg-surface-high pl-10 pr-4 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        />
      </div>

      <div className="flex items-center justify-between px-1 text-xs text-muted-foreground">
        <span>
          {questions.length} {questions.length === 1 ? "question" : "questions"}
        </span>
        {needsWork > 0 && (
          <span className="inline-flex items-center gap-1 text-spark-foreground dark:text-spark">
            <TriangleAlertIcon className="size-3.5" />
            {needsWork} need attention
          </span>
        )}
      </div>

      <ol className="-mx-1 flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-1 pb-2">
        {questions.map((question, index) => {
          const matches =
            search === "" ||
            question.question.toLowerCase().includes(search) ||
            question.answers.some((a) => a.answer.toLowerCase().includes(search));
          if (!matches) return null;

          const issues = questionIssues(question);
          const round = roundOf(question.questionId);
          const thumbnail = question.imageUrl ?? question.imagePreviewUrl;
          const selected = question.questionId === selectedId;

          return (
            <li
              key={question.questionId}
              draggable={search === ""}
              onDragStart={(e) => {
                setDragIndex(index);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setOverIndex(index);
              }}
              onDragLeave={() => setOverIndex((current) => (current === index ? null : current))}
              onDrop={(e) => {
                e.preventDefault();
                if (dragIndex !== null && dragIndex !== index) onMove(dragIndex, index);
                setDragIndex(null);
                setOverIndex(null);
              }}
              onDragEnd={() => {
                setDragIndex(null);
                setOverIndex(null);
              }}
              className={cn(
                "rounded-2xl transition",
                overIndex === index && dragIndex !== null && dragIndex !== index && "ring-2 ring-primary ring-offset-2 ring-offset-background",
                dragIndex === index && "opacity-40",
              )}
            >
              <button
                type="button"
                onClick={() => onSelect(question.questionId)}
                className={cn(
                  "group flex w-full items-center gap-2.5 rounded-2xl p-2.5 text-left transition",
                  selected ? "bg-secondary text-secondary-foreground shadow-sm" : "hover:bg-surface-high",
                )}
              >
                {search === "" && (
                  <GripVerticalIcon className="size-4 shrink-0 cursor-grab text-muted-foreground/50 group-hover:text-muted-foreground" />
                )}
                <span
                  className={cn(
                    "grid size-8 shrink-0 place-items-center rounded-xl font-display text-sm font-bold",
                    selected ? "bg-primary text-primary-foreground" : "bg-surface-highest",
                  )}
                >
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block truncate text-sm", !question.question && "italic text-muted-foreground")}>
                    {question.question || "Untitled question"}
                  </span>
                  <span className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                    {round !== undefined && (
                      <span className="inline-flex items-center gap-1">
                        <span className="size-2 rounded-full" style={{ background: roundColour(round) }} />
                        Round {round + 1}
                      </span>
                    )}
                    <span>{question.answers.length} answers</span>
                    <span>{Math.round(question.questionShowTimeMs / 1000)}s</span>
                  </span>
                </span>
                {thumbnail && <img src={thumbnail} alt="" className="size-9 shrink-0 rounded-lg object-cover" />}
                {issues.length > 0 && (
                  <TriangleAlertIcon className="size-4 shrink-0 text-spark" aria-label={issues.join(" ")} />
                )}
              </button>
            </li>
          );
        })}
      </ol>

      <button
        type="button"
        onClick={onAdd}
        className="flex h-12 items-center justify-center gap-2 rounded-2xl border-2 border-dashed text-sm font-medium text-muted-foreground transition hover:border-primary hover:bg-primary/5 hover:text-primary"
      >
        <PlusIcon className="size-4" />
        Add question
        <kbd className="ml-1 rounded bg-muted px-1.5 text-[0.65rem]">Alt+N</kbd>
      </button>
    </div>
  );
}
