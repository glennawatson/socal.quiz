import { useRef } from "react";
import { CheckIcon, ClockIcon, CopyIcon, LightbulbIcon, PlusIcon, Trash2Icon, TriangleAlertIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ImagePicker } from "@/components/ImagePicker";
import {
  answerStyle,
  type DraftAnswer,
  type DraftQuestion,
  MaxAnswers,
  MinAnswers,
  questionIssues,
  TimePresets,
} from "@/lib/quiz";
import { cn } from "@/lib/utils";

interface QuestionEditorProps {
  question: DraftQuestion;
  number: number;
  onChange: (question: DraftQuestion) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

/**
 * Edits one question in place: its text, answers (one click marks the right one), time, pictures and explanation.
 *
 * @param props - The question, its number, and the change, duplicate and delete handlers.
 * @returns The editor.
 */
export function QuestionEditor({ question, number, onChange, onDuplicate, onDelete }: QuestionEditorProps) {
  const answerInputs = useRef<(HTMLInputElement | null)[]>([]);
  const issues = questionIssues(question);
  const seconds = Math.round(question.questionShowTimeMs / 1000);

  const update = (change: Partial<DraftQuestion>): void => {
    onChange({ ...question, ...change });
  };

  const updateAnswer = (index: number, change: Partial<DraftAnswer>): void => {
    update({ answers: question.answers.map((a, i) => (i === index ? { ...a, ...change } : a)) });
  };

  const addAnswer = (): void => {
    if (question.answers.length >= MaxAnswers) return;
    update({ answers: [...question.answers, { answerId: crypto.randomUUID(), answer: "" }] });
    // Focus the new answer once React has rendered it.
    requestAnimationFrame(() => answerInputs.current[question.answers.length]?.focus());
  };

  const removeAnswer = (index: number): void => {
    const removed = question.answers[index];
    update({
      answers: question.answers.filter((_, i) => i !== index),
      correctAnswerId: removed?.answerId === question.correctAnswerId ? "" : question.correctAnswerId,
    });
  };

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="rounded-full bg-primary px-3 py-1 font-display text-sm font-bold text-primary-foreground">
            Question {number}
          </span>
          {issues.length === 0 ? (
            <span className="inline-flex items-center gap-1 text-sm text-success">
              <CheckIcon className="size-4" />
              Ready to play
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-sm text-spark-foreground dark:text-spark">
              <TriangleAlertIcon className="size-4" />
              {issues[0]}
            </span>
          )}
        </div>
        <div className="flex gap-1">
          <Button variant="ghost" size="sm" onClick={onDuplicate} title="Duplicate (Alt+D)">
            <CopyIcon />
            Duplicate
          </Button>
          <Button variant="destructive" size="sm" onClick={onDelete}>
            <Trash2Icon />
            Delete
          </Button>
        </div>
      </div>

      <section className="rounded-[1.75rem] bg-surface-low p-5">
        <label htmlFor={`q-${question.questionId}`} className="mb-2 block text-sm font-medium text-muted-foreground">
          Question
        </label>
        <textarea
          id={`q-${question.questionId}`}
          value={question.question}
          onChange={(e) => update({ question: e.target.value })}
          placeholder="What would you like to ask?"
          rows={2}
          className="field-sizing-content min-h-16 w-full resize-none bg-transparent font-display text-2xl font-semibold leading-snug outline-none placeholder:text-muted-foreground/50"
        />
        <p className="mt-1 text-xs text-muted-foreground">
          Discord formatting works: **bold**, *italics*, `code` and ||spoilers||.
        </p>
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-lg font-semibold">Answers</h3>
          <span className="text-xs text-muted-foreground">Tap a letter to mark the right answer</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {question.answers.map((answer, index) => {
            const style = answerStyle(index);
            const isCorrect = answer.answerId === question.correctAnswerId;
            return (
              <div
                key={answer.answerId}
                className={cn(
                  "group flex items-center gap-3 rounded-2xl border-2 bg-card p-2.5 pr-2 transition",
                  isCorrect ? "border-success bg-success/5 shadow-md shadow-success/10" : "border-transparent bg-surface-low",
                )}
              >
                <button
                  type="button"
                  onClick={() => update({ correctAnswerId: answer.answerId })}
                  aria-pressed={isCorrect}
                  aria-label={`Mark answer ${style.letter} as correct`}
                  title={isCorrect ? "The correct answer" : "Mark as correct"}
                  className={cn(
                    "relative grid size-11 shrink-0 place-items-center rounded-xl font-display text-lg font-bold text-white shadow-sm transition hover:scale-105",
                    style.tile,
                  )}
                >
                  {style.letter}
                  {isCorrect && (
                    <span className="absolute -right-1.5 -top-1.5 grid size-5 place-items-center rounded-full bg-success text-white ring-2 ring-card">
                      <CheckIcon className="size-3" />
                    </span>
                  )}
                </button>
                <input
                  ref={(el) => {
                    answerInputs.current[index] = el;
                  }}
                  value={answer.answer}
                  onChange={(e) => updateAnswer(index, { answer: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && index === question.answers.length - 1) {
                      e.preventDefault();
                      addAnswer();
                    }
                  }}
                  placeholder={`Answer ${style.letter}`}
                  className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground/60"
                />
                <ImagePicker
                  compact
                  label={`Answer ${style.letter} picture`}
                  src={answer.imageUrl ?? answer.imagePreviewUrl}
                  onPick={(url) => updateAnswer(index, { imageUrl: url })}
                  onClear={() =>
                    updateAnswer(index, { imageUrl: undefined, imagePartitionKey: undefined, imagePreviewUrl: undefined })
                  }
                />
                <button
                  type="button"
                  onClick={() => removeAnswer(index)}
                  disabled={question.answers.length <= MinAnswers}
                  className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground opacity-0 transition hover:bg-destructive/10 hover:text-destructive group-hover:opacity-100 focus-visible:opacity-100 disabled:hidden"
                  aria-label={`Remove answer ${style.letter}`}
                >
                  <XIcon className="size-4" />
                </button>
              </div>
            );
          })}
          {question.answers.length < MaxAnswers && (
            <button
              type="button"
              onClick={addAnswer}
              className="flex min-h-16 items-center justify-center gap-2 rounded-2xl border-2 border-dashed text-sm font-medium text-muted-foreground transition hover:border-primary hover:bg-primary/5 hover:text-primary"
            >
              <PlusIcon className="size-4" />
              Add answer {answerStyle(question.answers.length).letter}
            </button>
          )}
        </div>
      </section>

      <section className="rounded-[1.75rem] bg-surface-low p-5">
        <div className="mb-3 flex items-center gap-2">
          <ClockIcon className="size-4 text-muted-foreground" />
          <h3 className="text-lg font-semibold">Time to answer</h3>
          <span className="ml-auto font-display text-2xl font-bold tabular-nums">{seconds}s</span>
        </div>
        <input
          type="range"
          min={5}
          max={120}
          step={5}
          value={seconds}
          onChange={(e) => update({ questionShowTimeMs: Number(e.target.value) * 1000 })}
          className="w-full accent-primary"
          aria-label="Seconds to answer"
        />
        <div className="mt-3 flex flex-wrap gap-2">
          {TimePresets.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => update({ questionShowTimeMs: preset * 1000 })}
              className={cn(
                "rounded-full border px-3 py-1 text-sm transition",
                preset === seconds ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
              )}
            >
              {preset}s
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">A round with its own time overrides this.</p>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <ImagePicker
          label="Question picture"
          src={question.imageUrl ?? question.imagePreviewUrl}
          onPick={(url) => update({ imageUrl: url })}
          onClear={() => update({ imageUrl: undefined, imagePartitionKey: undefined, imagePreviewUrl: undefined })}
        />
        <div className="grid content-start gap-2">
          <label htmlFor={`e-${question.questionId}`} className="flex items-center gap-1.5 text-sm font-medium">
            <LightbulbIcon className="size-4 text-spark" />
            Explanation
            <span className="font-normal text-muted-foreground">(shown after the reveal)</span>
          </label>
          <textarea
            id={`e-${question.questionId}`}
            value={question.explanation ?? ""}
            onChange={(e) => update({ explanation: e.target.value })}
            placeholder="A fun fact or why the answer is right"
            rows={4}
            className="field-sizing-content min-h-24 w-full resize-none rounded-2xl border bg-card p-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          />
          <ImagePicker
            label="Explanation picture"
            src={question.explanationImageUrl ?? question.explanationImagePreviewUrl}
            onPick={(url) => update({ explanationImageUrl: url })}
            onClear={() =>
              update({
                explanationImageUrl: undefined,
                explanationImagePartitionKey: undefined,
                explanationImagePreviewUrl: undefined,
              })
            }
          />
        </div>
      </div>
    </div>
  );
}
