import { useRef, useState } from "react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  HashIcon,
  LightbulbIcon,
  ListOrderedIcon,
  PlusIcon,
  SparkleIcon,
  TagIcon,
  ToggleLeftIcon,
  Trash2Icon,
  TriangleAlertIcon,
  TypeIcon,
  XIcon,
  type LucideIcon,
  ListChecksIcon,
} from "lucide-react";
import { QuestionType } from "@shared/index";
import { Button } from "@/components/ui/button";
import { ImagePicker } from "@/components/ImagePicker";
import {
  answerStyle,
  changeQuestionType,
  type DraftAnswer,
  type DraftQuestion,
  MaxAnswers,
  MinAnswers,
  moveItem,
  questionIssues,
  QuestionTypeOptions,
  TimePresets,
  typeOf,
} from "@/lib/quiz";
import { cn } from "@/lib/utils";

interface QuestionEditorProps {
  question: DraftQuestion;
  number: number;
  /** Tags used elsewhere in the bank, offered as suggestions. */
  knownTags?: string[];
  onChange: (question: DraftQuestion) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

const TypeIcons: Record<QuestionType, LucideIcon> = {
  [QuestionType.Choice]: ListChecksIcon,
  [QuestionType.TrueFalse]: ToggleLeftIcon,
  [QuestionType.Typed]: TypeIcon,
  [QuestionType.Number]: HashIcon,
  [QuestionType.Order]: ListOrderedIcon,
};

/** Multipliers offered for a question's points. */
const PointOptions = [1, 2, 3] as const;

/**
 * A row of removable chips with an input that adds one on Enter or comma.
 *
 * @param props - The values, change handler, placeholder and optional suggestions.
 * @returns The chip input.
 */
function ChipInput({
  values,
  onChange,
  placeholder,
  label,
  suggestions = [],
}: {
  values: string[];
  onChange: (values: string[]) => void;
  placeholder: string;
  label: string;
  suggestions?: string[];
}) {
  const [draft, setDraft] = useState("");
  const add = (value: string): void => {
    const trimmed = value.trim();
    if (trimmed !== "" && !values.some((v) => v.toLowerCase() === trimmed.toLowerCase())) onChange([...values, trimmed]);
    setDraft("");
  };
  const unused = suggestions.filter((s) => !values.some((v) => v.toLowerCase() === s.toLowerCase())).slice(0, 8);

  return (
    <div className="grid gap-2">
      <div className="flex min-h-11 flex-wrap items-center gap-1.5 rounded-2xl border bg-card px-2 py-1.5 focus-within:ring-3 focus-within:ring-ring/50">
        {values.map((value) => (
          <span key={value} className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-sm text-secondary-foreground">
            {value}
            <button
              type="button"
              onClick={() => onChange(values.filter((v) => v !== value))}
              className="rounded-full opacity-60 hover:opacity-100"
              aria-label={`Remove ${value}`}
            >
              <XIcon className="size-3" />
            </button>
          </span>
        ))}
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add(draft);
            } else if (e.key === "Backspace" && draft === "" && values.length > 0) {
              onChange(values.slice(0, -1));
            }
          }}
          onBlur={() => add(draft)}
          placeholder={values.length === 0 ? placeholder : ""}
          aria-label={label}
          className="h-8 min-w-24 flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-muted-foreground/60"
        />
      </div>
      {unused.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {unused.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => add(s)}
              className="rounded-full border border-dashed px-2.5 py-0.5 text-xs text-muted-foreground transition hover:border-primary hover:text-primary"
            >
              + {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Edits one question in place: its type, text, answers, time, pictures, hint, explanation, tags and points.
 *
 * @param props - The question, its number, known tags, and the change, duplicate and delete handlers.
 * @returns The editor.
 */
export function QuestionEditor({ question, number, knownTags = [], onChange, onDuplicate, onDelete }: QuestionEditorProps) {
  const answerInputs = useRef<(HTMLInputElement | null)[]>([]);
  const issues = questionIssues(question);
  const seconds = Math.round(question.questionShowTimeMs / 1000);
  const type = typeOf(question);
  const isOrder = type === QuestionType.Order;
  const usesAnswerList = type === QuestionType.Choice || isOrder;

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

      <div role="radiogroup" aria-label="Question type" className="flex gap-2 overflow-x-auto pb-1">
        {QuestionTypeOptions.map((option) => {
          const Icon = TypeIcons[option.type];
          const selected = option.type === type;
          return (
            <button
              key={option.type}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(changeQuestionType(question, option.type))}
              title={option.hint}
              className={cn(
                "flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-2 text-sm transition",
                selected ? "border-primary bg-primary/10 font-semibold text-primary" : "hover:bg-accent",
              )}
            >
              <Icon className="size-4" />
              {option.label}
            </button>
          );
        })}
      </div>

      <section className="rounded-[1.75rem] bg-surface-low p-5">
        <label htmlFor={`q-${question.questionId}`} className="mb-2 block text-sm font-medium text-muted-foreground">
          Question
        </label>
        <textarea
          id={`q-${question.questionId}`}
          value={question.question}
          onChange={(e) => update({ question: e.target.value })}
          placeholder={
            type === QuestionType.TrueFalse
              ? "Say something that is true or false"
              : isOrder
                ? "What should players put in order? For example: oldest to newest"
                : "What would you like to ask?"
          }
          rows={2}
          className="field-sizing-content min-h-16 w-full resize-none bg-transparent font-display text-2xl font-semibold leading-snug outline-none placeholder:text-muted-foreground/50"
        />
        <p className="mt-1 text-xs text-muted-foreground">
          Discord formatting works: **bold**, *italics*, `code` and ||spoilers||.
        </p>
      </section>

      {usesAnswerList && (
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-lg font-semibold">{isOrder ? "Items, in the right order" : "Answers"}</h3>
            <span className="text-xs text-muted-foreground">
              {isOrder ? "Players see them shuffled and type the letters in order" : "Tap a letter to mark the right answer"}
            </span>
          </div>
          <div className={cn("grid gap-3", !isOrder && "sm:grid-cols-2")}>
            {question.answers.map((answer, index) => {
              const style = answerStyle(index);
              const isCorrect = !isOrder && answer.answerId === question.correctAnswerId;
              return (
                <div
                  key={answer.answerId}
                  className={cn(
                    "group flex items-center gap-3 rounded-2xl border-2 bg-card p-2.5 pr-2 transition",
                    isCorrect ? "border-success bg-success/5 shadow-md shadow-success/10" : "border-transparent bg-surface-low",
                  )}
                >
                  {isOrder ? (
                    <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-secondary font-display text-lg font-bold text-secondary-foreground">
                      {index + 1}
                    </span>
                  ) : (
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
                  )}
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
                    placeholder={isOrder ? `Item ${index + 1}` : `Answer ${style.letter}`}
                    className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground/60"
                  />
                  {isOrder ? (
                    <div className="flex">
                      <button
                        type="button"
                        onClick={() => update({ answers: moveItem(question.answers, index, index - 1) })}
                        disabled={index === 0}
                        className="grid size-8 place-items-center rounded-full text-muted-foreground transition hover:bg-accent disabled:opacity-30"
                        aria-label={`Move item ${index + 1} up`}
                      >
                        <ArrowUpIcon className="size-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => update({ answers: moveItem(question.answers, index, index + 1) })}
                        disabled={index === question.answers.length - 1}
                        className="grid size-8 place-items-center rounded-full text-muted-foreground transition hover:bg-accent disabled:opacity-30"
                        aria-label={`Move item ${index + 1} down`}
                      >
                        <ArrowDownIcon className="size-4" />
                      </button>
                    </div>
                  ) : (
                    <ImagePicker
                      compact
                      label={`Answer ${style.letter} picture`}
                      src={answer.imageUrl ?? answer.imagePreviewUrl}
                      onPick={(url) => updateAnswer(index, { imageUrl: url })}
                      onClear={() =>
                        updateAnswer(index, { imageUrl: undefined, imagePartitionKey: undefined, imagePreviewUrl: undefined })
                      }
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => removeAnswer(index)}
                    disabled={question.answers.length <= MinAnswers}
                    className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground opacity-0 transition hover:bg-destructive/10 hover:text-destructive group-hover:opacity-100 focus-visible:opacity-100 disabled:hidden"
                    aria-label={`Remove ${isOrder ? "item" : "answer"} ${index + 1}`}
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
                {isOrder ? `Add item ${question.answers.length + 1}` : `Add answer ${answerStyle(question.answers.length).letter}`}
              </button>
            )}
          </div>
        </section>
      )}

      {type === QuestionType.TrueFalse && (
        <section>
          <h3 className="mb-3 text-lg font-semibold">Which is right?</h3>
          <div className="grid grid-cols-2 gap-3">
            {question.answers.slice(0, 2).map((answer, index) => {
              const isCorrect = answer.answerId === question.correctAnswerId;
              return (
                <button
                  key={answer.answerId}
                  type="button"
                  aria-pressed={isCorrect}
                  onClick={() => update({ correctAnswerId: answer.answerId })}
                  className={cn(
                    "flex h-20 items-center justify-center gap-2 rounded-2xl border-2 font-display text-2xl font-bold transition",
                    isCorrect
                      ? "border-success bg-success/10 text-success shadow-md shadow-success/10"
                      : "border-transparent bg-surface-low hover:bg-surface-high",
                  )}
                >
                  {isCorrect && <CheckIcon className="size-6" />}
                  {answer.answer || (index === 0 ? "True" : "False")}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {type === QuestionType.Typed && (
        <section className="rounded-[1.75rem] bg-surface-low p-5">
          <h3 className="text-lg font-semibold">Answers that count</h3>
          <p className="mb-3 text-sm text-muted-foreground">
            Add every spelling you'd accept. Capitals, accents and small typos are forgiven automatically.
          </p>
          <ChipInput
            values={question.acceptedAnswers ?? []}
            onChange={(acceptedAnswers) => update({ acceptedAnswers })}
            placeholder="Type an answer and press Enter"
            label="Accepted answers"
          />
        </section>
      )}

      {type === QuestionType.Number && (
        <section className="grid gap-4 rounded-[1.75rem] bg-surface-low p-5 sm:grid-cols-2">
          <label className="grid gap-2">
            <span className="text-lg font-semibold">The right number</span>
            <input
              type="number"
              inputMode="decimal"
              value={question.numericAnswer ?? ""}
              onChange={(e) => update({ numericAnswer: e.target.value === "" ? undefined : Number(e.target.value) })}
              placeholder="1969"
              className="h-14 rounded-2xl border bg-card px-4 font-display text-2xl font-bold tabular-nums outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          </label>
          <label className="grid content-start gap-2">
            <span className="text-lg font-semibold">Close enough within</span>
            <input
              type="number"
              min={0}
              inputMode="decimal"
              value={question.tolerance ?? ""}
              onChange={(e) => update({ tolerance: e.target.value === "" ? undefined : Math.abs(Number(e.target.value)) })}
              placeholder="0"
              className="h-14 rounded-2xl border bg-card px-4 text-xl tabular-nums outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            />
            <span className="text-xs text-muted-foreground">If nobody is that close, the nearest guess still wins.</span>
          </label>
        </section>
      )}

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

      <section className="grid gap-5 rounded-[1.75rem] bg-surface-low p-5 lg:grid-cols-2">
        <label className="grid content-start gap-2">
          <span className="flex items-center gap-1.5 text-sm font-medium">
            <SparkleIcon className="size-4 text-spark" />
            Hint
            <span className="font-normal text-muted-foreground">(costs half the points)</span>
          </span>
          <input
            value={question.hint ?? ""}
            onChange={(e) => update({ hint: e.target.value })}
            placeholder={
              type === QuestionType.Choice && question.answers.length > 3
                ? "Leave blank to offer a 50:50 instead"
                : "A clue players can ask for"
            }
            className="h-11 rounded-2xl border bg-card px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          />
        </label>
        <div className="grid content-start gap-2">
          <span className="text-sm font-medium">Points</span>
          <div className="flex gap-2" role="radiogroup" aria-label="Points">
            {PointOptions.map((option) => {
              const selected = (question.points ?? 1) === option;
              return (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => update({ points: option === 1 ? undefined : option })}
                  className={cn(
                    "h-11 flex-1 rounded-2xl border font-display font-bold transition",
                    selected ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent",
                  )}
                >
                  ×{option}
                </button>
              );
            })}
          </div>
        </div>
        <div className="grid gap-2 lg:col-span-2">
          <span className="flex items-center gap-1.5 text-sm font-medium">
            <TagIcon className="size-4 text-muted-foreground" />
            Tags
            <span className="font-normal text-muted-foreground">(start a quiz with only one tag, like "history")</span>
          </span>
          <ChipInput
            values={question.tags ?? []}
            onChange={(tags) => update({ tags })}
            placeholder="Add a tag and press Enter"
            label="Tags"
            suggestions={knownTags}
          />
        </div>
      </section>
    </div>
  );
}
