import { CheckIcon, LockIcon } from "lucide-react";
import { QuestionType } from "@shared/index";
import { answerStyle, type DraftQuestion, typeOf } from "@/lib/quiz";
import { cn } from "@/lib/utils";

/** What players are told to do, matching the bot's English text. */
const Instructions: Record<QuestionType, string> = {
  [QuestionType.Choice]: "Pick an answer with the buttons below.",
  [QuestionType.TrueFalse]: "Pick an answer with the buttons below.",
  [QuestionType.Typed]: "Press Answer and type your answer.",
  [QuestionType.Number]: "Press Answer and type a number. The closest guess wins if nobody is spot on.",
  [QuestionType.Order]: "Press Answer and type the letters in the right order, such as BCAD.",
};

/**
 * Describes the right answer the way the reveal shows it.
 *
 * @param question - The question.
 * @returns The answer text, or undefined when it is not set yet.
 */
function revealText(question: DraftQuestion): string | undefined {
  switch (typeOf(question)) {
    case QuestionType.Typed:
      return question.acceptedAnswers?.[0];
    case QuestionType.Number:
      return question.numericAnswer?.toString();
    case QuestionType.Order:
      return question.answers.map((a) => a.answer).filter((a) => a !== "").join(" → ") || undefined;
    case QuestionType.Choice:
    case QuestionType.TrueFalse: {
      const index = question.answers.findIndex((a) => a.answerId === question.correctAnswerId);
      const answer = question.answers[index];
      return answer ? `${answerStyle(index).letter} · ${answer.answer}` : undefined;
    }
  }
}

/**
 * Shows a question the way players see it in Discord: the bot's post with its countdown and buttons,
 * then the reveal with the right answer and explanation.
 *
 * @param props - The question and its round label.
 * @returns The preview.
 */
export function DiscordPreview({ question, label }: { question: DraftQuestion; label: string }) {
  const image = question.imageUrl ?? question.imagePreviewUrl;
  const explanationImage = question.explanationImageUrl ?? question.explanationImagePreviewUrl;
  const type = typeOf(question);
  const buttons = type === QuestionType.Choice || type === QuestionType.TrueFalse;
  const listsAnswers = buttons || type === QuestionType.Order;
  const reveal = revealText(question);
  const hasHint = (question.hint?.trim() ?? "") !== "" || (type === QuestionType.Choice && question.answers.length > 3);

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

          <div className="mt-1.5 rounded border-l-4 border-[#6d4aff] bg-[#2b2d31] p-3">
            <div className="text-sm font-semibold text-white">{label}</div>
            <div className="mt-1.5 whitespace-pre-wrap text-sm font-semibold text-white">
              {question.question || <span className="font-normal italic text-[#949ba4]">Your question appears here</span>}
            </div>
            {listsAnswers && (
              <div className="mt-2 space-y-0.5 text-sm">
                {question.answers.map((answer, index) => (
                  <div key={answer.answerId}>
                    <span className="font-semibold text-white">{answerStyle(index).letter}</span> ·{" "}
                    {answer.answer || <span className="italic text-[#949ba4]">empty</span>}
                  </div>
                ))}
                {type === QuestionType.Order && (
                  <div className="text-[0.7rem] text-[#949ba4]">Players see these shuffled.</div>
                )}
              </div>
            )}
            {image && <img src={image} alt="" className="mt-3 max-h-48 rounded object-contain" />}
            <div className="mt-2 text-[0.7rem] text-[#949ba4]">{Instructions[type]}</div>
            <div className="mt-2 text-xs">
              ⏱️ Ends in {Math.round(question.questionShowTimeMs / 1000)} seconds · 0 answered
            </div>
          </div>

          <div className="mt-2 flex flex-wrap gap-2">
            {buttons ? (
              question.answers.map((answer, index) => (
                <span key={answer.answerId} className="max-w-full truncate rounded bg-[#4e5058] px-3 py-1.5 text-sm font-medium text-white">
                  {answerStyle(index).letter} · {answer.answer || "…"}
                </span>
              ))
            ) : (
              <span className="rounded bg-[#5865f2] px-3 py-1.5 text-sm font-medium text-white">✏️ Answer</span>
            )}
          </div>
          {hasHint && (
            <div className="mt-2 flex">
              <span className="rounded bg-[#4e5058] px-3 py-1.5 text-sm font-medium text-white">💡 Hint</span>
            </div>
          )}

          <div className="mt-4 rounded border-l-4 border-[#23a55a] bg-[#2b2d31] p-3 text-sm">
            <div className="flex items-center gap-1.5 font-semibold text-white">
              <CheckIcon className="size-4 text-[#23a55a]" />
              The reveal
            </div>
            <div className={cn("mt-1", !reveal && "italic text-[#949ba4]")}>
              {reveal ? `The correct answer was: ${reveal}` : "Set the right answer to see the reveal"}
            </div>
            {question.explanation && <div className="mt-1 whitespace-pre-wrap">Explanation: {question.explanation}</div>}
            {explanationImage && <img src={explanationImage} alt="" className="mt-3 max-h-40 rounded object-contain" />}
            <div className="mt-2 flex items-center gap-1 text-[0.7rem] text-[#949ba4]">
              <LockIcon className="size-3" />
              Each player also sees privately whether they were right.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
