import type { AnswerView, QuestionRequestBody, QuestionView } from "@shared/index";

/** Discord shows at most this many answer buttons. */
export const MaxAnswers = 6;

/** The fewest answers a question can have. */
export const MinAnswers = 2;

/** Discord refuses images larger than this. */
export const MaxImageBytes = 8 * 1024 * 1024;

/** Quick picks for how long a question stays open, in seconds. */
export const TimePresets = [10, 15, 20, 30, 45, 60] as const;

/** An answer being edited: its stored image, plus a newly chosen one waiting to upload. */
export interface DraftAnswer extends AnswerView {
  /** A new image to upload on save: a pasted link or a `data:` URL from a dropped file. */
  imageUrl?: string | undefined;
}

/** A question being edited, with new images waiting to upload on save. */
export interface DraftQuestion extends Omit<QuestionView, "answers"> {
  answers: DraftAnswer[];
  /** A new question image to upload on save. */
  imageUrl?: string | undefined;
  /** A new explanation image to upload on save. */
  explanationImageUrl?: string | undefined;
}

/** Each answer slot's letter and colour, matching the buttons players press in Discord. */
export const AnswerStyles = [
  { letter: "A", tile: "bg-answer-a", ring: "ring-answer-a", text: "text-answer-a", soft: "bg-answer-a/10" },
  { letter: "B", tile: "bg-answer-b", ring: "ring-answer-b", text: "text-answer-b", soft: "bg-answer-b/10" },
  { letter: "C", tile: "bg-answer-c", ring: "ring-answer-c", text: "text-answer-c", soft: "bg-answer-c/10" },
  { letter: "D", tile: "bg-answer-d", ring: "ring-answer-d", text: "text-answer-d", soft: "bg-answer-d/10" },
  { letter: "E", tile: "bg-answer-e", ring: "ring-answer-e", text: "text-answer-e", soft: "bg-answer-e/10" },
  { letter: "F", tile: "bg-answer-f", ring: "ring-answer-f", text: "text-answer-f", soft: "bg-answer-f/10" },
] as const;

/**
 * Looks up the letter and colours for an answer slot.
 *
 * @param index - The answer's 0-based position.
 * @returns Its style, wrapping round for safety.
 */
export function answerStyle(index: number): (typeof AnswerStyles)[number] {
  return AnswerStyles[index % AnswerStyles.length] ?? AnswerStyles[0];
}

/**
 * Creates an empty question with two blank answers.
 *
 * @param timeMs - How long the question stays open.
 * @returns The new question.
 */
export function newQuestion(timeMs = 20000): DraftQuestion {
  return {
    questionId: crypto.randomUUID(),
    question: "",
    answers: [
      { answerId: crypto.randomUUID(), answer: "" },
      { answerId: crypto.randomUUID(), answer: "" },
    ],
    correctAnswerId: "",
    questionShowTimeMs: timeMs,
  };
}

/**
 * Copies a question with new IDs, keeping which answer is correct. New images are kept; stored ones are not,
 * because they belong to the original question.
 *
 * @param question - The question to copy.
 * @returns The copy.
 */
export function duplicateQuestion(question: DraftQuestion): DraftQuestion {
  const answers = question.answers.map((answer) => ({
    answerId: crypto.randomUUID(),
    answer: answer.answer,
    imageUrl: answer.imageUrl,
  }));
  const correctIndex = question.answers.findIndex((a) => a.answerId === question.correctAnswerId);
  return {
    questionId: crypto.randomUUID(),
    question: question.question,
    answers,
    correctAnswerId: answers[correctIndex]?.answerId ?? "",
    questionShowTimeMs: question.questionShowTimeMs,
    explanation: question.explanation,
    imageUrl: question.imageUrl,
    explanationImageUrl: question.explanationImageUrl,
  };
}

/**
 * Lists what stops a question from being playable.
 *
 * @param question - The question to check.
 * @returns Plain-language problems; empty when the question is ready.
 */
export function questionIssues(question: DraftQuestion): string[] {
  const issues: string[] = [];
  if (question.question.trim() === "") {
    issues.push("Write the question.");
  }
  // A picture-only answer counts as filled in.
  const filled = question.answers.filter(
    (a) => a.answer.trim() !== "" || a.imageUrl !== undefined || a.imagePartitionKey !== undefined,
  );
  if (filled.length < MinAnswers) {
    issues.push(`Give at least ${MinAnswers} answers.`);
  }
  if (filled.length < question.answers.length) {
    issues.push("Fill in or remove the empty answers.");
  }
  if (!question.answers.some((a) => a.answerId === question.correctAnswerId)) {
    issues.push("Pick the correct answer.");
  }
  return issues;
}

/**
 * Converts a draft into what the save request expects.
 *
 * @param question - The draft.
 * @returns The request body for the question.
 */
export function toRequestQuestion(question: DraftQuestion): QuestionRequestBody {
  return {
    questionId: question.questionId,
    question: question.question.trim(),
    answers: question.answers.map((a) => ({
      answerId: a.answerId,
      answer: a.answer.trim(),
      imagePartitionKey: a.imagePartitionKey,
      imageUrl: a.imageUrl,
    })),
    correctAnswerId: question.correctAnswerId,
    questionShowTimeMs: question.questionShowTimeMs,
    imagePartitionKey: question.imagePartitionKey,
    explanation: question.explanation?.trim() === "" ? undefined : question.explanation,
    explanationImagePartitionKey: question.explanationImagePartitionKey,
    imageUrl: question.imageUrl,
    explanationImageUrl: question.explanationImageUrl,
  };
}

/** The result of reading pasted questions. */
export interface QuickImportResult {
  /** The questions that were read. */
  questions: DraftQuestion[];
  /** Blocks that could not be read, with the reason. */
  skipped: string[];
}

/**
 * Reads questions typed or pasted as plain text. Blocks are separated by a blank line: the first line is the
 * question, each following line is an answer, and the right answer starts with `*`. Lines may start with
 * `-`, `A)`, `1.` and similar markers.
 *
 * @param text - The pasted text.
 * @param timeMs - The time to give each question.
 * @returns The questions read, and the blocks skipped.
 */
export function parseQuickImport(text: string, timeMs: number): QuickImportResult {
  const questions: DraftQuestion[] = [];
  const skipped: string[] = [];
  const blocks = text
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter((block) => block !== "");

  for (const block of blocks) {
    const [first, ...rest] = block.split("\n").map((line) => line.trim()).filter((line) => line !== "");
    const title = first?.replace(/^(\d+[.)]|Q\d*[:.)])\s*/i, "") ?? "";
    let correctIndex = -1;
    const answers = rest.map((line, index) => {
      const isCorrect = line.startsWith("*");
      if (isCorrect && correctIndex === -1) {
        correctIndex = index;
      }
      const textOnly = line.replace(/^\*\s*/, "").replace(/^([-•]|[A-Fa-f][.):]|\d+[.)])\s*/, "");
      return { answerId: crypto.randomUUID(), answer: textOnly };
    });

    if (title === "" || answers.length < MinAnswers) {
      skipped.push(`"${title || block.slice(0, 30)}" needs a question line and at least ${MinAnswers} answers.`);
      continue;
    }
    if (answers.length > MaxAnswers) {
      skipped.push(`"${title}" has more than ${MaxAnswers} answers.`);
      continue;
    }

    questions.push({
      questionId: crypto.randomUUID(),
      question: title,
      answers,
      correctAnswerId: answers[correctIndex]?.answerId ?? "",
      questionShowTimeMs: timeMs,
    });
  }

  return { questions, skipped };
}

/**
 * Reads a dropped or pasted image file as a `data:` URL the server can download from.
 *
 * @param file - The image file.
 * @returns The data URL.
 */
export async function readImageFile(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error(`${file.name} is not an image.`);
  }
  if (file.size > MaxImageBytes) {
    throw new Error(`${file.name} is over Discord's 8 MB limit.`);
  }

  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(typeof reader.result === "string" ? reader.result : "");
    };
    reader.onerror = () => {
      reject(new Error(`Could not read ${file.name}.`));
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Moves an item within a list.
 *
 * @param items - The list.
 * @param from - The item's current index.
 * @param to - Its new index.
 * @returns A new list with the item moved.
 */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const result = [...items];
  const [moved] = result.splice(from, 1);
  if (moved === undefined) {
    return result;
  }
  result.splice(Math.max(0, Math.min(to, result.length)), 0, moved);
  return result;
}

/**
 * Picks a stable gradient for a server or bank from its ID, so each one is easy to tell apart.
 *
 * @param seed - The ID or name.
 * @returns A CSS background value.
 */
export function seedGradient(seed: string): string {
  let hash = 0;
  for (const char of seed) {
    hash = (hash * 31 + char.charCodeAt(0)) % 360;
  }
  return `linear-gradient(135deg, oklch(0.62 0.19 ${hash}), oklch(0.72 0.16 ${(hash + 60) % 360}))`;
}

/** Colours for rounds, so the same round is recognisable in the list and the rounds board. */
export const RoundColours = [
  "oklch(0.62 0.2 286)",
  "oklch(0.75 0.16 75)",
  "oklch(0.65 0.16 245)",
  "oklch(0.7 0.17 145)",
  "oklch(0.66 0.19 25)",
  "oklch(0.66 0.13 195)",
] as const;

/**
 * Picks a round's colour.
 *
 * @param index - The round's 0-based position.
 * @returns A CSS colour.
 */
export function roundColour(index: number): string {
  return RoundColours[index % RoundColours.length] ?? RoundColours[0];
}
