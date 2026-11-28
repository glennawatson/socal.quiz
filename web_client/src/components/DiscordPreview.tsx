import { CheckIcon } from "lucide-react";
import { answerStyle, type DraftQuestion } from "@/lib/quiz";
import { cn } from "@/lib/utils";

/**
 * Shows a question the way players see it in Discord: the bot's post with the answer buttons,
 * then the reveal with the right answer and explanation.
 *
 * @param props - The question and its round label.
 * @returns The preview.
 */
export function DiscordPreview({ question, label }: { question: DraftQuestion; label: string }) {
  const image = question.imageUrl ?? question.imagePreviewUrl;
  const explanationImage = question.explanationImageUrl ?? question.explanationImagePreviewUrl;
  const correctIndex = question.answers.findIndex((a) => a.answerId === question.correctAnswerId);
  const correct = question.answers[correctIndex];

  return (
    <div className="overflow-hidden rounded-[1.5rem] bg-[#313338] text-[#dbdee1] shadow-xl">
      <div className="flex items-center gap-2 border-b border-white/5 bg-[#2b2d31] px-4 py-2.5 text-xs text-[#949ba4]">
        <span className="size-2 rounded-full bg-[#23a55a]" />
        Live preview in Discord
      </div>

      <div className="flex gap-3 p-4">
        <div className="grid size-10 shrink-0 place-items-center rounded-full bg-[#5865f2] font-display text-sm font-bold text-white">
          Q
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="font-medium text-white">Quiz Bot</span>
            <span className="rounded bg-[#5865f2] px-1 text-[0.6rem] font-semibold uppercase text-white">App</span>
            <span className="text-xs text-[#949ba4]">Today</span>
          </div>

          <div className="mt-1.5 rounded border-l-4 border-[#5865f2] bg-[#2b2d31] p-3">
            <div className="text-sm font-semibold text-white">{label}</div>
            <div className="mt-1.5 whitespace-pre-wrap text-sm">
              <span className="font-semibold text-white">Question</span>:{" "}
              {question.question || <span className="italic text-[#949ba4]">Your question appears here</span>}
            </div>
            <div className="mt-1 space-y-0.5 text-sm">
              {question.answers.map((answer, index) => (
                <div key={answer.answerId}>
                  {answerStyle(index).letter}: {answer.answer || <span className="italic text-[#949ba4]">empty</span>}
                </div>
              ))}
            </div>
            {image && <img src={image} alt="" className="mt-3 max-h-48 rounded object-contain" />}
            <div className="mt-2 text-[0.7rem] text-[#949ba4]">
              Select the correct answer by clicking the buttons below. · {Math.round(question.questionShowTimeMs / 1000)}s
            </div>
          </div>

          <div className="mt-2 flex flex-wrap gap-2">
            {question.answers.map((answer, index) => (
              <span
                key={answer.answerId}
                className="min-w-12 rounded bg-[#5865f2] px-4 py-1.5 text-center text-sm font-medium text-white"
              >
                {answerStyle(index).letter}
              </span>
            ))}
          </div>

          <div className="mt-4 rounded border-l-4 border-[#23a55a] bg-[#2b2d31] p-3 text-sm">
            <div className="flex items-center gap-1.5 font-semibold text-white">
              <CheckIcon className="size-4 text-[#23a55a]" />
              The reveal
            </div>
            <div className={cn("mt-1", !correct && "italic text-[#949ba4]")}>
              {correct
                ? `The correct answer was: ${answerStyle(correctIndex).letter}: ${correct.answer}`
                : "Pick the correct answer to see the reveal"}
            </div>
            {question.explanation && <div className="mt-1 whitespace-pre-wrap">Explanation: {question.explanation}</div>}
            {explanationImage && <img src={explanationImage} alt="" className="mt-3 max-h-40 rounded object-contain" />}
          </div>
        </div>
      </div>
    </div>
  );
}
