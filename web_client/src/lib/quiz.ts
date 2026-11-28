import { QuestionType, QuizFormat, type AnswerView, type QuestionRequestBody, type QuestionView } from "@shared/index";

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

/** How each question type is described in the editor. */
export const QuestionTypeOptions = [
  { type: QuestionType.Choice, label: "Multiple choice", hint: "Pick one of up to six answers" },
  { type: QuestionType.TrueFalse, label: "True or false", hint: "Two buttons" },
  { type: QuestionType.Typed, label: "Type the answer", hint: "Close spellings count" },
  { type: QuestionType.Number, label: "Closest number", hint: "Nearest guess wins" },
  { type: QuestionType.Order, label: "Put in order", hint: "Players type the letters in order" },
] as const;

/** How each game format is described on the settings and control room pages. */
export const FormatOptions = [
  { value: QuizFormat.Classic, label: "Classic", detail: "Everyone plays every question; most points wins." },
  { value: QuizFormat.LastStanding, label: "Last one standing", detail: "A wrong or missed answer knocks you out." },
  { value: QuizFormat.ThreeLives, label: "Three lives", detail: "Each wrong or missed answer costs a life; three and you're out." },
  { value: QuizFormat.FastestFinger, label: "Fastest finger", detail: "Only the quickest right answer to each question scores." },
] as const;

/**
 * The question's type, defaulting to multiple choice.
 *
 * @param question - The question.
 * @returns Its type.
 */
export function typeOf(question: Pick<QuestionView, "type">): QuestionType {
  return question.type ?? QuestionType.Choice;
}

/**
 * Makes a pair of True and False answers.
 *
 * @returns The answers.
 */
function trueFalseAnswers(): DraftAnswer[] {
  return [
    { answerId: crypto.randomUUID(), answer: "True" },
    { answerId: crypto.randomUUID(), answer: "False" },
  ];
}

/**
 * Switches a question to another type, keeping what still makes sense: the wording, time, pictures and
 * explanation, and answers where the new type uses them.
 *
 * @param question - The question.
 * @param type - The new type.
 * @returns The converted question.
 */
export function changeQuestionType(question: DraftQuestion, type: QuestionType): DraftQuestion {
  const base: DraftQuestion = { ...question, type };
  const correct = question.answers.find((a) => a.answerId === question.correctAnswerId)?.answer.trim();
  switch (type) {
    case QuestionType.TrueFalse: {
      const answers = trueFalseAnswers();
      return { ...base, answers, correctAnswerId: correct?.toLowerCase() === "false" ? (answers[1]?.answerId ?? "") : "" };
    }
    case QuestionType.Typed:
      return { ...base, acceptedAnswers: question.acceptedAnswers ?? (correct ? [correct] : []) };
    case QuestionType.Number: {
      const guess = Number(correct);
      return { ...base, numericAnswer: question.numericAnswer ?? (Number.isFinite(guess) ? guess : undefined) };
    }
    case QuestionType.Order:
    case QuestionType.Choice:
      return question.answers.length >= MinAnswers ? base : { ...base, answers: [...question.answers, ...trueFalseAnswers()].slice(0, MinAnswers) };
  }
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
    type: question.type,
    acceptedAnswers: question.acceptedAnswers ? [...question.acceptedAnswers] : undefined,
    numericAnswer: question.numericAnswer,
    tolerance: question.tolerance,
    hint: question.hint,
    tags: question.tags ? [...question.tags] : undefined,
    points: question.points,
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

  const type = typeOf(question);
  if (type === QuestionType.Typed) {
    if (!question.acceptedAnswers?.some((a) => a.trim() !== "")) issues.push("Add at least one accepted answer.");
    return issues;
  }
  if (type === QuestionType.Number) {
    if (question.numericAnswer === undefined || !Number.isFinite(question.numericAnswer)) issues.push("Enter the right number.");
    return issues;
  }

  // A picture-only answer counts as filled in.
  const filled = question.answers.filter(
    (a) => a.answer.trim() !== "" || a.imageUrl !== undefined || a.imagePartitionKey !== undefined,
  );
  if (filled.length < MinAnswers) {
    issues.push(type === QuestionType.Order ? `Give at least ${MinAnswers} items.` : `Give at least ${MinAnswers} answers.`);
  }
  if (filled.length < question.answers.length) {
    issues.push(type === QuestionType.Order ? "Fill in or remove the empty items." : "Fill in or remove the empty answers.");
  }
  if (type !== QuestionType.Order && !question.answers.some((a) => a.answerId === question.correctAnswerId)) {
    issues.push("Pick the correct answer.");
  }
  return issues;
}

/**
 * Tidies a list of words: trimmed, blanks removed, no repeats (ignoring case).
 *
 * @param values - The words.
 * @returns The tidy list, or undefined when it is empty.
 */
export function tidyList(values: readonly string[] | undefined): string[] | undefined {
  const seen = new Set<string>();
  const tidy: string[] = [];
  for (const value of values ?? []) {
    const trimmed = value.trim();
    const key = trimmed.toLowerCase();
    if (trimmed !== "" && !seen.has(key)) {
      seen.add(key);
      tidy.push(trimmed);
    }
  }
  return tidy.length > 0 ? tidy : undefined;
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
    type: typeOf(question) === QuestionType.Choice ? undefined : question.type,
    acceptedAnswers: tidyList(question.acceptedAnswers),
    numericAnswer: question.numericAnswer,
    tolerance: question.tolerance && question.tolerance > 0 ? question.tolerance : undefined,
    hint: question.hint?.trim() ? question.hint.trim() : undefined,
    tags: tidyList(question.tags),
    points: question.points && question.points !== 1 ? question.points : undefined,
  };
}

/**
 * Lists every tag used in a bank, most used first.
 *
 * @param questions - The bank's questions.
 * @returns The tags with how many questions use each.
 */
export function bankTags(questions: readonly Pick<QuestionView, "tags">[]): { tag: string; count: number }[] {
  return Map.groupBy(questions.flatMap((q) => q.tags ?? []), (tag) => tag)
    .entries()
    .map(([tag, uses]) => ({ tag, count: uses.length }))
    .toArray()
    .toSorted((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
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

  const { promise, resolve, reject } = Promise.withResolvers<string>();
  const reader = new FileReader();
  reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
  reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
  reader.readAsDataURL(file);
  return await promise;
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
