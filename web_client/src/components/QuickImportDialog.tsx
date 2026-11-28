import { useMemo, useState } from "react";
import { ClipboardPasteIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { type DraftQuestion, parseQuickImport } from "@/lib/quiz";

const Example = `What is the capital of France?
- Berlin
* Paris
- Madrid

Which planet is the largest?
* Jupiter
- Saturn
- Mars
- Venus`;

interface QuickImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  timeMs: number;
  onImport: (questions: DraftQuestion[]) => void;
}

/**
 * Adds many questions at once from plain text: one block per question, the right answer marked with `*`.
 *
 * @param props - Whether it is open, the time to give each question, and the import handler.
 * @returns The dialog.
 */
export function QuickImportDialog({ open, onOpenChange, timeMs, onImport }: QuickImportDialogProps) {
  const [text, setText] = useState("");
  const result = useMemo(() => parseQuickImport(text, timeMs), [text, timeMs]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl rounded-[1.75rem]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display text-2xl">
            <ClipboardPasteIcon className="size-6 text-primary" />
            Paste questions
          </DialogTitle>
          <DialogDescription>
            Put each question on its own line with its answers underneath, and a blank line between questions. Start
            the right answer with <code className="rounded bg-muted px-1">*</code>.
          </DialogDescription>
        </DialogHeader>

        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={Example}
          rows={12}
          className="w-full rounded-2xl border bg-surface-low p-4 font-mono text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          aria-label="Questions to import"
        />

        <div className="text-sm">
          {text.trim() === "" ? (
            <button type="button" className="text-primary hover:underline" onClick={() => setText(Example)}>
              Try the example
            </button>
          ) : (
            <span className="text-muted-foreground">
              Ready to add <strong className="text-foreground">{result.questions.length}</strong>{" "}
              {result.questions.length === 1 ? "question" : "questions"}
              {result.questions.some((q) => !q.correctAnswerId) && ", some still need a correct answer"}.
            </span>
          )}
          {result.skipped.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-destructive">
              {result.skipped.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={result.questions.length === 0}
            onClick={() => {
              onImport(result.questions);
              setText("");
              onOpenChange(false);
            }}
          >
            Add {result.questions.length || ""} {result.questions.length === 1 ? "question" : "questions"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
