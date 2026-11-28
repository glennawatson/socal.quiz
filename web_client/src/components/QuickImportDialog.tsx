import { useEffect, useMemo, useRef, useState } from "react";
import { ClipboardPasteIcon, DownloadCloudIcon, FileUpIcon, GlobeIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { type DraftQuestion, parseQuickImport } from "@/lib/quiz";
import {
  CsvColumns,
  fetchTriviaCategories,
  fetchTriviaQuestions,
  type ImportResult,
  questionsFromCsv,
  questionsFromJson,
  type TriviaCategory,
  type TriviaRequest,
} from "@/lib/transfer";
import { cn } from "@/lib/utils";

const Example = `What is the capital of France?
- Berlin
* Paris
- Madrid

Which planet is the largest?
* Jupiter
- Saturn
- Mars
- Venus`;

type Source = "paste" | "file" | "trivia";

interface QuickImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  timeMs: number;
  onImport: (questions: DraftQuestion[]) => void;
}

/**
 * Shows how many questions are ready and why any were skipped.
 *
 * @param props - The import result.
 * @returns The summary.
 */
function ImportSummary({ result }: { result: ImportResult }) {
  return (
    <div className="text-sm">
      <span className="text-muted-foreground">
        Ready to add <strong className="text-foreground">{result.questions.length}</strong>{" "}
        {result.questions.length === 1 ? "question" : "questions"}
        {result.questions.some((q) => !q.correctAnswerId && (q.type ?? "choice") === "choice") &&
          ", some still need a correct answer"}
        .
      </span>
      {result.skipped.length > 0 && (
        <ul className="mt-2 max-h-28 list-disc overflow-y-auto pl-5 text-destructive">
          {result.skipped.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Adds many questions at once: pasted as plain text, from a CSV or JSON file, or from Open Trivia DB.
 *
 * @param props - Whether it is open, the time to give each question, and the import handler.
 * @returns The dialog.
 */
export function QuickImportDialog({ open, onOpenChange, timeMs, onImport }: QuickImportDialogProps) {
  const [source, setSource] = useState<Source>("paste");
  const [text, setText] = useState("");
  const [fileResult, setFileResult] = useState<ImportResult | undefined>();
  const [fileName, setFileName] = useState("");
  const [triviaResult, setTriviaResult] = useState<ImportResult | undefined>();
  const [categories, setCategories] = useState<TriviaCategory[]>([]);
  const [trivia, setTrivia] = useState<TriviaRequest>({ amount: 10 });
  const [loadingTrivia, setLoadingTrivia] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const seconds = Math.round(timeMs / 1000);
  const pasted = useMemo(() => parseQuickImport(text, timeMs), [text, timeMs]);

  useEffect(() => {
    if (!open || source !== "trivia" || categories.length > 0) return;
    const controller = new AbortController();
    fetchTriviaCategories(controller.signal)
      .then(setCategories)
      .catch(() => setCategories([]));
    return () => controller.abort();
  }, [open, source, categories.length]);

  const result: ImportResult | undefined =
    source === "paste" ? (text.trim() === "" ? undefined : pasted) : source === "file" ? fileResult : triviaResult;

  const readFile = async (file: File): Promise<void> => {
    setFileName(file.name);
    const content = await file.text();
    setFileResult(file.name.toLowerCase().endsWith(".json") ? questionsFromJson(content, seconds) : questionsFromCsv(content, seconds));
  };

  const loadTrivia = async (): Promise<void> => {
    setLoadingTrivia(true);
    try {
      setTriviaResult({ questions: await fetchTriviaQuestions(trivia, seconds), skipped: [] });
    } catch (error) {
      setTriviaResult({ questions: [], skipped: [error instanceof Error ? error.message : String(error)] });
    } finally {
      setLoadingTrivia(false);
    }
  };

  const finish = (): void => {
    if (!result) return;
    onImport(result.questions);
    setText("");
    setFileResult(undefined);
    setTriviaResult(undefined);
    onOpenChange(false);
  };

  const count = result?.questions.length ?? 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl rounded-[1.75rem]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display text-2xl">
            <DownloadCloudIcon className="size-6 text-primary" />
            Import questions
          </DialogTitle>
          <DialogDescription>Paste a list, load a spreadsheet or JSON file, or pull questions from Open Trivia DB.</DialogDescription>
        </DialogHeader>

        <Tabs value={source} onValueChange={(value) => setSource(value as Source)}>
          <TabsList className="w-full">
            <TabsTrigger value="paste">
              <ClipboardPasteIcon />
              Paste
            </TabsTrigger>
            <TabsTrigger value="file">
              <FileUpIcon />
              CSV or JSON
            </TabsTrigger>
            <TabsTrigger value="trivia">
              <GlobeIcon />
              Open Trivia DB
            </TabsTrigger>
          </TabsList>

          <TabsContent value="paste" className="grid gap-3 pt-3">
            <p className="text-sm text-muted-foreground">
              Put each question on its own line with its answers underneath, and a blank line between questions. Start the
              right answer with <code className="rounded bg-muted px-1">*</code>.
            </p>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={Example}
              rows={11}
              className="w-full rounded-2xl border bg-surface-low p-4 font-mono text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              aria-label="Questions to import"
            />
            {text.trim() === "" && (
              <button type="button" className="justify-self-start text-sm text-primary hover:underline" onClick={() => setText(Example)}>
                Try the example
              </button>
            )}
          </TabsContent>

          <TabsContent value="file" className="grid gap-3 pt-3">
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const file = e.dataTransfer.files[0];
                if (file) void readFile(file);
              }}
              className="grid place-items-center gap-2 rounded-2xl border-2 border-dashed p-8 text-sm text-muted-foreground transition hover:border-primary hover:bg-primary/5 hover:text-primary"
            >
              <FileUpIcon className="size-8" />
              {fileName ? <span className="font-medium text-foreground">{fileName}</span> : "Drop a .csv or .json file, or click to choose"}
            </button>
            <input
              ref={fileInput}
              type="file"
              accept=".csv,.json,text/csv,application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void readFile(file);
                e.target.value = "";
              }}
            />
            <details className="rounded-2xl bg-surface-low p-3 text-xs text-muted-foreground">
              <summary className="cursor-pointer font-medium text-foreground">Spreadsheet columns</summary>
              <p className="mt-2">
                The first row names the columns. Only <code>question</code> is required; the rest are optional and can be in any
                order:
              </p>
              <p className="mt-1 font-mono">{CsvColumns.join(", ")}</p>
              <p className="mt-2">
                <code>type</code> is choice, truefalse, typed, number or order. <code>correct</code> is a letter (A to F) or the
                answer's text. Separate lists such as <code>accepted</code> and <code>tags</code> with <code>|</code>. Export a
                bank to get a ready-made template.
              </p>
            </details>
          </TabsContent>

          <TabsContent value="trivia" className="grid gap-3 pt-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-sm">
                Category
                <select
                  value={trivia.category ?? ""}
                  onChange={(e) => setTrivia({ ...trivia, category: e.target.value ? Number(e.target.value) : undefined })}
                  className="h-10 rounded-xl border bg-card px-3"
                >
                  <option value="">Any category</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                How many
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={trivia.amount}
                  onChange={(e) => setTrivia({ ...trivia, amount: Math.min(50, Math.max(1, Number(e.target.value) || 1)) })}
                  className="h-10 rounded-xl border bg-card px-3"
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Difficulty">
              {([undefined, "easy", "medium", "hard"] as const).map((difficulty) => (
                <button
                  key={difficulty ?? "any"}
                  type="button"
                  role="radio"
                  aria-checked={trivia.difficulty === difficulty}
                  onClick={() => setTrivia({ ...trivia, difficulty })}
                  className={cn(
                    "rounded-full border px-3 py-1 text-sm capitalize transition",
                    trivia.difficulty === difficulty ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
                  )}
                >
                  {difficulty ?? "Any difficulty"}
                </button>
              ))}
              <span className="w-px bg-border" />
              {([undefined, "multiple", "boolean"] as const).map((kind) => (
                <button
                  key={kind ?? "any"}
                  type="button"
                  role="radio"
                  aria-checked={trivia.type === kind}
                  onClick={() => setTrivia({ ...trivia, type: kind })}
                  className={cn(
                    "rounded-full border px-3 py-1 text-sm transition",
                    trivia.type === kind ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
                  )}
                >
                  {kind === "multiple" ? "Multiple choice" : kind === "boolean" ? "True or false" : "Any type"}
                </button>
              ))}
            </div>
            <Button variant="tonal" onClick={() => void loadTrivia()} disabled={loadingTrivia} className="justify-self-start">
              <GlobeIcon />
              {loadingTrivia ? "Fetching…" : triviaResult ? "Fetch a different set" : "Fetch questions"}
            </Button>
            {triviaResult && triviaResult.questions.length > 0 && (
              <ol className="max-h-36 list-decimal overflow-y-auto rounded-2xl bg-surface-low py-2 pl-8 pr-3 text-sm">
                {triviaResult.questions.map((q) => (
                  <li key={q.questionId} className="truncate">
                    {q.question}
                  </li>
                ))}
              </ol>
            )}
            <p className="text-xs text-muted-foreground">
              Questions from{" "}
              <a href="https://opentdb.com" target="_blank" rel="noreferrer" className="underline">
                Open Trivia DB
              </a>{" "}
              are free to use under CC BY-SA 4.0. They're tagged with their category and difficulty.
            </p>
          </TabsContent>
        </Tabs>

        {result && <ImportSummary result={result} />}

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={count === 0} onClick={finish}>
            Add {count || ""} {count === 1 ? "question" : "questions"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
