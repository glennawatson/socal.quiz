import { QuestionType } from "@shared/index";
import { type DraftQuestion, MaxAnswers, MinAnswers, typeOf } from "@/lib/quiz";

/** The columns of a question spreadsheet, in order. */
export const CsvColumns = [
  "question",
  "type",
  "answer1",
  "answer2",
  "answer3",
  "answer4",
  "answer5",
  "answer6",
  "correct",
  "accepted",
  "number",
  "tolerance",
  "hint",
  "explanation",
  "tags",
  "seconds",
  "points",
] as const;

/** What reading a file produced. */
export interface ImportResult {
  questions: DraftQuestion[];
  /** Rows or entries that could not be read, with the reason. */
  skipped: string[];
}

/**
 * Quotes a spreadsheet cell when it needs it.
 *
 * @param value - The cell.
 * @returns The cell as CSV.
 */
function csvCell(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

/**
 * Splits CSV text into rows of cells, following quoted cells across commas and line breaks.
 *
 * @param text - The CSV text.
 * @returns The rows.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/**
 * Splits a list cell written as "a | b | c".
 *
 * @param value - The cell.
 * @returns The items.
 */
function splitList(value: string | undefined): string[] {
  return (value ?? "")
    .split("|")
    .map((v) => v.trim())
    .filter((v) => v !== "");
}

/**
 * Writes questions as a spreadsheet anyone can edit and import again. Pictures are not included.
 *
 * @param questions - The questions.
 * @returns The CSV text.
 */
export function questionsToCsv(questions: readonly DraftQuestion[]): string {
  const lines = [CsvColumns.join(",")];
  for (const q of questions) {
    const answers = Array.from({ length: MaxAnswers }, (_, i) => q.answers[i]?.answer ?? "");
    const type = typeOf(q);
    const correctIndex = q.answers.findIndex((a) => a.answerId === q.correctAnswerId);
    const usesAnswers = type === QuestionType.Choice || type === QuestionType.TrueFalse || type === QuestionType.Order;
    const cells = [
      q.question,
      type,
      ...(usesAnswers ? answers : answers.map(() => "")),
      correctIndex >= 0 && type !== QuestionType.Order ? String.fromCharCode(65 + correctIndex) : "",
      (q.acceptedAnswers ?? []).join(" | "),
      q.numericAnswer?.toString() ?? "",
      q.tolerance?.toString() ?? "",
      q.hint ?? "",
      q.explanation ?? "",
      (q.tags ?? []).join(" | "),
      String(Math.round(q.questionShowTimeMs / 1000)),
      q.points?.toString() ?? "",
    ];
    lines.push(cells.map(csvCell).join(","));
  }
  return `${lines.join("\r\n")}\r\n`;
}

/**
 * Reads a number cell.
 *
 * @param value - The cell.
 * @returns The number, or undefined when blank or not a number.
 */
function optionalNumber(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  const number = Number(value.replaceAll(",", ""));
  return Number.isFinite(number) ? number : undefined;
}

/**
 * Trims a cell, treating a blank one as missing.
 *
 * @param value - The cell.
 * @returns The trimmed text, or undefined when blank.
 */
function blankToUndefined(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed === "" ? undefined : trimmed;
}

/**
 * Builds a question from named fields, checking what its type needs.
 *
 * @param fields - The fields, as read from a row or a JSON entry.
 * @param label - How to name it in a skipped message.
 * @param defaultSeconds - The time when none is given.
 * @returns The question, or why it was skipped.
 */
function questionFromFields(
  fields: Record<string, string | undefined>,
  label: string,
  defaultSeconds: number,
): DraftQuestion | string {
  const text = fields["question"]?.trim() ?? "";
  if (text === "") return `${label}: the question is blank.`;

  const rawType = (blankToUndefined(fields["type"])?.toLowerCase() ?? QuestionType.Choice) as QuestionType;
  if (!Object.values(QuestionType).includes(rawType)) return `${label}: "${rawType}" is not a question type.`;

  const answerTexts = Array.from({ length: MaxAnswers }, (_, i) => fields[`answer${i + 1}`]?.trim() ?? "").filter((a) => a !== "");
  const answers = (rawType === QuestionType.TrueFalse && answerTexts.length === 0 ? ["True", "False"] : answerTexts).map((answer) => ({
    answerId: crypto.randomUUID(),
    answer,
  }));

  const correct = fields["correct"]?.trim() ?? "";
  const byLetter = /^[A-Fa-f]$/.test(correct) ? correct.toUpperCase().charCodeAt(0) - 65 : -1;
  const byText = answers.findIndex((a) => a.answer.toLowerCase() === correct.toLowerCase());
  const correctAnswer = answers[byLetter >= 0 ? byLetter : byText];

  const question: DraftQuestion = {
    questionId: crypto.randomUUID(),
    question: text,
    answers,
    correctAnswerId: correctAnswer?.answerId ?? "",
    questionShowTimeMs: (optionalNumber(fields["seconds"]) ?? defaultSeconds) * 1000,
    type: rawType === QuestionType.Choice ? undefined : rawType,
    acceptedAnswers: splitList(fields["accepted"]).length > 0 ? splitList(fields["accepted"]) : undefined,
    numericAnswer: optionalNumber(fields["number"]),
    tolerance: optionalNumber(fields["tolerance"]),
    hint: blankToUndefined(fields["hint"]),
    explanation: blankToUndefined(fields["explanation"]),
    tags: splitList(fields["tags"]).length > 0 ? splitList(fields["tags"]) : undefined,
    points: optionalNumber(fields["points"]),
  };

  if (rawType === QuestionType.Typed && !question.acceptedAnswers) {
    question.acceptedAnswers = correct !== "" ? [correct] : answerTexts.slice(0, 1);
    if (question.acceptedAnswers.length === 0) return `${label}: a typed question needs an accepted answer.`;
  }
  if (rawType === QuestionType.Number && question.numericAnswer === undefined) {
    question.numericAnswer = optionalNumber(correct);
    if (question.numericAnswer === undefined) return `${label}: a number question needs its number.`;
  }
  const needsAnswers = rawType === QuestionType.Choice || rawType === QuestionType.TrueFalse || rawType === QuestionType.Order;
  if (needsAnswers && answers.length < MinAnswers) return `${label}: needs at least ${MinAnswers} answers.`;
  if ((rawType === QuestionType.Choice || rawType === QuestionType.TrueFalse) && !correctAnswer) {
    return `${label}: the correct answer "${correct}" is not one of the answers.`;
  }
  return question;
}

/**
 * Reads questions from a spreadsheet with a header row. Columns can be in any order; unknown ones are ignored.
 *
 * @param text - The CSV text.
 * @param defaultSeconds - The time for rows without one.
 * @returns The questions, and the rows skipped.
 */
export function questionsFromCsv(text: string, defaultSeconds = 20): ImportResult {
  const [header, ...rows] = parseCsv(text.replace(/^﻿/, ""));
  if (!header) return { questions: [], skipped: ["The file is empty."] };
  const names = header.map((h) => h.trim().toLowerCase());
  if (!names.includes("question")) return { questions: [], skipped: ['The first row needs a "question" column.'] };

  return splitImported(
    rows.map((row, index) =>
      questionFromFields(Object.fromEntries(names.map((name, i) => [name, row[i]])), `Row ${index + 2}`, defaultSeconds),
    ),
  );
}

/**
 * Separates the questions read from the reasons others were skipped.
 *
 * @param read - Each row or entry: a question, or why it was skipped.
 * @returns The questions and the skipped reasons, in their original order.
 */
function splitImported(read: readonly (DraftQuestion | string)[]): ImportResult {
  return {
    questions: read.filter((item) => typeof item !== "string"),
    skipped: read.filter((item) => typeof item === "string"),
  };
}

/** A question in the portable JSON format. */
export interface PortableQuestion {
  question: string;
  type?: string | undefined;
  answers?: string[] | undefined;
  correct?: string | number | undefined;
  accepted?: string[] | undefined;
  number?: number | undefined;
  tolerance?: number | undefined;
  hint?: string | undefined;
  explanation?: string | undefined;
  tags?: string[] | undefined;
  seconds?: number | undefined;
  points?: number | undefined;
}

/**
 * Writes questions as portable JSON, without IDs or pictures, so they can be shared and imported anywhere.
 *
 * @param bankName - The bank's name.
 * @param questions - The questions.
 * @returns The JSON text.
 */
export function questionsToJson(bankName: string, questions: readonly DraftQuestion[]): string {
  const portable: PortableQuestion[] = questions.map((q) => {
    const type = typeOf(q);
    const usesAnswers = type === QuestionType.Choice || type === QuestionType.TrueFalse || type === QuestionType.Order;
    const correctIndex = q.answers.findIndex((a) => a.answerId === q.correctAnswerId);
    return {
      question: q.question,
      type,
      answers: usesAnswers ? q.answers.map((a) => a.answer) : undefined,
      correct: correctIndex >= 0 && type !== QuestionType.Order ? correctIndex : undefined,
      accepted: q.acceptedAnswers,
      number: q.numericAnswer,
      tolerance: q.tolerance,
      hint: q.hint,
      explanation: q.explanation,
      tags: q.tags,
      seconds: Math.round(q.questionShowTimeMs / 1000),
      points: q.points,
    };
  });
  return JSON.stringify({ name: bankName, questions: portable }, null, 2);
}

/**
 * Reads questions from portable JSON: either a list of questions or `{ name, questions }`.
 *
 * @param text - The JSON text.
 * @param defaultSeconds - The time for questions without one.
 * @returns The questions, and the entries skipped.
 */
export function questionsFromJson(text: string, defaultSeconds = 20): ImportResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { questions: [], skipped: ["The file is not valid JSON."] };
  }
  const entries: unknown = Array.isArray(data) ? data : (data as { questions?: unknown } | null)?.questions;
  if (!Array.isArray(entries)) return { questions: [], skipped: ["Expected a list of questions."] };

  return splitImported(entries.map((entry: unknown, index): DraftQuestion | string => {
    if (typeof entry !== "object" || entry === null) {
      return `Question ${index + 1}: not an object.`;
    }
    const q = entry as PortableQuestion;
    const answers = Array.isArray(q.answers) ? q.answers.map(String) : [];
    const correct = typeof q.correct === "number" ? String.fromCharCode(65 + q.correct) : q.correct;
    const fields: Record<string, string | undefined> = {
      question: typeof q.question === "string" ? q.question : "",
      type: q.type,
      correct,
      accepted: Array.isArray(q.accepted) ? q.accepted.join("|") : undefined,
      number: q.number?.toString(),
      tolerance: q.tolerance?.toString(),
      hint: q.hint,
      explanation: q.explanation,
      tags: Array.isArray(q.tags) ? q.tags.join("|") : undefined,
      seconds: q.seconds?.toString(),
      points: q.points?.toString(),
      ...Object.fromEntries(answers.slice(0, MaxAnswers).map((a, i) => [`answer${i + 1}`, a])),
    };
    return questionFromFields(fields, `Question ${index + 1}`, defaultSeconds);
  }));
}

/**
 * Starts a download of text as a file.
 *
 * @param fileName - The file name.
 * @param text - The contents.
 * @param mimeType - The file type.
 */
export function downloadText(fileName: string, text: string, mimeType: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: mimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

/** An Open Trivia DB category. */
export interface TriviaCategory {
  id: number;
  name: string;
}

/** What to ask Open Trivia DB for. */
export interface TriviaRequest {
  amount: number;
  category?: number | undefined;
  difficulty?: "easy" | "medium" | "hard" | undefined;
  type?: "multiple" | "boolean" | undefined;
}

interface TriviaResult {
  category: string;
  type: "multiple" | "boolean";
  difficulty: string;
  question: string;
  correct_answer: string;
  incorrect_answers: string[];
}

const TriviaBase = "https://opentdb.com";

/** Open Trivia DB's reasons for returning no questions. */
const TriviaErrors: Record<number, string> = {
  1: "Open Trivia DB doesn't have that many questions for this choice. Try fewer.",
  2: "Open Trivia DB didn't understand the request.",
  5: "Open Trivia DB allows one request every five seconds. Wait a moment and try again.",
};

/**
 * Lists Open Trivia DB's categories.
 *
 * @param signal - Cancels the request.
 * @returns The categories, by name.
 */
export async function fetchTriviaCategories(signal?: AbortSignal): Promise<TriviaCategory[]> {
  const response = await fetch(`${TriviaBase}/api_category.php`, { signal: signal ?? null });
  const data = (await response.json()) as { trivia_categories: TriviaCategory[] };
  return data.trivia_categories.toSorted((a, b) => a.name.localeCompare(b.name));
}

/**
 * Turns Open Trivia DB results into questions, shuffling each answer list and tagging each question with its
 * category and difficulty.
 *
 * @param results - The results, already decoded.
 * @param seconds - The time to give each question.
 * @param random - Returns a number in [0, 1).
 * @returns The questions.
 */
export function triviaToQuestions(results: readonly TriviaResult[], seconds: number, random: () => number = Math.random): DraftQuestion[] {
  return results.map((result) => {
    const isBoolean = result.type === "boolean";
    const texts = isBoolean ? ["True", "False"] : [result.correct_answer, ...result.incorrect_answers];
    const answers = texts.map((answer) => ({ answerId: crypto.randomUUID(), answer }));
    if (!isBoolean) {
      for (let i = answers.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        const a = answers[i];
        const b = answers[j];
        if (a && b) {
          answers[i] = b;
          answers[j] = a;
        }
      }
    }
    return {
      questionId: crypto.randomUUID(),
      question: result.question,
      answers,
      correctAnswerId: answers.find((a) => a.answer === result.correct_answer)?.answerId ?? "",
      questionShowTimeMs: seconds * 1000,
      type: isBoolean ? QuestionType.TrueFalse : undefined,
      tags: [result.category.replace(/^(Entertainment|Science): /, ""), result.difficulty],
    };
  });
}

/**
 * Fetches questions from Open Trivia DB.
 *
 * @param request - How many and which kind.
 * @param seconds - The time to give each question.
 * @param signal - Cancels the request.
 * @returns The questions.
 */
export async function fetchTriviaQuestions(request: TriviaRequest, seconds: number, signal?: AbortSignal): Promise<DraftQuestion[]> {
  const params = new URLSearchParams({ amount: String(request.amount), encode: "url3986" });
  if (request.category) params.set("category", String(request.category));
  if (request.difficulty) params.set("difficulty", request.difficulty);
  if (request.type) params.set("type", request.type);

  const response = await fetch(`${TriviaBase}/api.php?${params}`, { signal: signal ?? null });
  if (response.status === 429) throw new Error(TriviaErrors[5]);
  const data = (await response.json()) as { response_code: number; results: TriviaResult[] };
  if (data.response_code !== 0) throw new Error(TriviaErrors[data.response_code] ?? "Open Trivia DB returned no questions.");

  // url3986 encoding avoids HTML entities, so every field decodes cleanly.
  const decoded = data.results.map((r) => ({
    category: decodeURIComponent(r.category),
    type: r.type,
    difficulty: decodeURIComponent(r.difficulty),
    question: decodeURIComponent(r.question),
    correct_answer: decodeURIComponent(r.correct_answer),
    incorrect_answers: r.incorrect_answers.map(decodeURIComponent),
  }));
  return triviaToQuestions(decoded, seconds);
}
