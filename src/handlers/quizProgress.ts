import { type Question, QuestionType } from "../question.interfaces.ts";
import { FormatLives, QuizFormat } from "../quizConfig.interfaces.ts";
import type { AnswerEvent } from "./answerEvent.interfaces.ts";
import { addScores, rankScores, type RankedScore } from "./scoreboard.ts";
import { scoreQuestion } from "./scoring.ts";
import { displayedAnswers, getCurrentQuestion, type QuizState } from "./quizState.interfaces.ts";

/** What happened to an incoming player event. */
export type RecordOutcome = "answer" | "hint" | "ignored";

/**
 * Clears the per-question state and makes a question current.
 *
 * @param quiz - The quiz state, updated in place.
 * @param question - The question about to be shown.
 */
export function startQuestion(quiz: QuizState, question: Question): void {
  quiz.currentQuestionId = question.questionId;
  quiz.answers = [];
  quiz.hintsUsed = [];
  quiz.answeredUsersForQuestion = [];
  quiz.correctUsersForQuestion = [];
  quiz.lastPoints = {};
  quiz.lastEliminated = [];
  quiz.lastLostLife = [];
  quiz.paused = false;
}

/**
 * Applies a player's answer or hint request to the current question. Each player's first answer counts;
 * answers for another question, from knocked-out players, or from players outside a tie-breaker are ignored.
 *
 * @param quiz - The quiz state, updated in place.
 * @param event - What the player did.
 * @param elapsedMs - How long after the question opened it arrived, not counting pauses.
 * @returns Whether it was recorded as an answer, a hint, or ignored.
 */
export function recordAnswer(quiz: QuizState, event: AnswerEvent, elapsedMs: number): RecordOutcome {
  const current = getCurrentQuestion(quiz);
  if (!current) return "ignored";
  if (event.questionId !== undefined && event.questionId !== current.question.questionId) return "ignored";
  if (quiz.onlyUserIds && !quiz.onlyUserIds.includes(event.userId)) return "ignored";
  if (quiz.eliminated.includes(event.userId)) return "ignored";

  if (event.kind === "hint") {
    if (!quiz.hintsUsed.includes(event.userId)) quiz.hintsUsed.push(event.userId);
    // The hint request and the answer are separate requests that can arrive in either order. The player was shown
    // the hint either way, so an answer that got here first still pays for it.
    const answered = quiz.answers.find((answer) => answer.userId === event.userId);
    if (answered) answered.hintUsed = true;
    return "hint";
  }

  if (quiz.answeredUsersForQuestion.includes(event.userId)) return "ignored";

  const type = current.question.type ?? QuestionType.Choice;
  const isChoice = type === QuestionType.Choice || type === QuestionType.TrueFalse;
  if (isChoice && !current.question.answers.some((a) => a.answerId === event.selectedAnswerId)) return "ignored";
  if (!isChoice && (event.text ?? "").trim() === "") return "ignored";

  const teamId = event.roles?.find((role) => quiz.teamRoleIds.includes(role));
  if (teamId) quiz.teams[event.userId] = teamId;
  if (!quiz.players.includes(event.userId)) quiz.players.push(event.userId);

  quiz.answeredUsersForQuestion.push(event.userId);
  quiz.answers.push({
    userId: event.userId,
    answerId: event.selectedAnswerId,
    text: event.text,
    boosted: quiz.rules.confidence && event.boosted === true,
    hintUsed: quiz.hintsUsed.includes(event.userId),
    elapsedMs: Math.max(0, elapsedMs),
    teamId,
    token: event.token,
    applicationId: event.applicationId,
  });
  return "answer";
}

/**
 * Keeps the points of only the quickest correct answer. Answers arrive in order, so the first of equally fast
 * answers wins. Wrong answers keep their points, so a lost wager still costs.
 *
 * @param answers - The question's answers, in the order they arrived.
 * @param points - Each player's points for the question.
 * @param correctUserIds - Who got it right.
 * @returns The points with every other correct answer set to zero.
 */
export function keepFastestCorrect(
  answers: readonly { userId: string; elapsedMs: number }[],
  points: Readonly<Record<string, number>>,
  correctUserIds: readonly string[],
): Record<string, number> {
  const right = new Set(correctUserIds);
  const fastest = answers
    .filter((answer) => right.has(answer.userId))
    .reduce<{ userId: string; elapsedMs: number } | undefined>(
      (best, answer) => (best === undefined || answer.elapsedMs < best.elapsedMs ? answer : best),
      undefined,
    );
  return Object.fromEntries(
    Object.entries(points).map(([userId, earned]) => [userId, right.has(userId) && userId !== fastest?.userId ? 0 : earned]),
  );
}

/**
 * Takes a life from everyone still in who got the question wrong or did not answer, and knocks out those with none
 * left. If nobody got it right, nobody loses a life; otherwise the game could end with no winner.
 *
 * @param quiz - The quiz state, updated in place.
 * @param correctUserIds - Who got the question right.
 * @param lives - How many lives each player starts with.
 */
function takeLives(quiz: QuizState, correctUserIds: readonly string[], lives: number): void {
  const missed = quiz.players.filter((userId) => !quiz.eliminated.includes(userId) && !correctUserIds.includes(userId));
  if (missed.length >= aliveCount(quiz)) return;

  // A game that was already running when lives were added has no count yet; start one.
  const livesLost = (quiz.livesLost ??= {});
  const out: string[] = [];
  const hurt: string[] = [];
  for (const userId of missed) {
    const lost = (livesLost[userId] ?? 0) + 1;
    livesLost[userId] = lost;
    (lost >= lives ? out : hurt).push(userId);
  }
  quiz.eliminated.push(...out);
  quiz.lastEliminated = out;
  quiz.lastLostLife = hurt;
}

/**
 * Scores the current question into the round and updates streaks and stats. In fastest finger only the quickest
 * correct answer scores; in the knockout formats everyone still in who got it wrong or did not answer loses a life.
 *
 * @param quiz - The quiz state, updated in place.
 * @param question - The question that just closed.
 * @param timeLimitMs - How long it was open for.
 * @param multiplier - The round's points multiplier.
 */
export function finishQuestion(quiz: QuizState, question: Question, timeLimitMs: number, multiplier: number): void {
  const result = scoreQuestion({
    question,
    answers: quiz.answers,
    timeLimitMs,
    rules: quiz.rules,
    multiplier,
    streaks: quiz.streaks,
    displayOrder: quiz.displayOrders[question.questionId],
  });

  const points =
    quiz.format === QuizFormat.FastestFinger
      ? keepFastestCorrect(quiz.answers, result.points, result.correctUserIds)
      : result.points;
  quiz.roundScores = addScores(quiz.roundScores, points);
  quiz.lastPoints = points;
  quiz.streaks = result.streaks;
  quiz.correctUsersForQuestion = result.correctUserIds;

  for (const [userId, streak] of Object.entries(result.streaks)) {
    quiz.bestStreaks[userId] = Math.max(quiz.bestStreaks[userId] ?? 0, streak);
  }
  // Everyone judged right answered, so their answers hold their times.
  const right = new Set(result.correctUserIds);
  for (const { userId, elapsedMs } of quiz.answers) {
    quiz.answeredCounts[userId] = (quiz.answeredCounts[userId] ?? 0) + 1;
    if (!right.has(userId)) continue;
    quiz.correctCounts[userId] = (quiz.correctCounts[userId] ?? 0) + 1;
    quiz.roundCorrect[userId] = (quiz.roundCorrect[userId] ?? 0) + 1;
    quiz.fastestCorrectMs[userId] = Math.min(quiz.fastestCorrectMs[userId] ?? elapsedMs, elapsedMs);
  }

  quiz.questionStats.push({
    questionId: question.questionId,
    question: question.question,
    roundIndex: quiz.roundIndex,
    answered: quiz.answers.length,
    correct: result.correctUserIds.length,
  });

  const lives = FormatLives[quiz.format];
  if (lives !== undefined) takeLives(quiz, result.correctUserIds, lives);
}

/**
 * Counts the players still in the game.
 *
 * @param quiz - The quiz state.
 * @returns Players who have answered and are not knocked out.
 */
export function aliveCount(quiz: QuizState): number {
  return quiz.players.filter((userId) => !quiz.eliminated.includes(userId)).length;
}

/**
 * Whether a knockout game is decided.
 *
 * @param quiz - The quiz state.
 * @returns True when one player or fewer is still in.
 */
export function isKnockoutDecided(quiz: QuizState): boolean {
  return FormatLives[quiz.format] !== undefined && quiz.players.length > 1 && aliveCount(quiz) <= 1;
}

/**
 * Adds the round's scores to the game totals and counts perfect rounds (every question right, at least three).
 *
 * @param quiz - The quiz state, updated in place.
 * @param questionsPlayed - How many questions the round played.
 */
export function finishRound(quiz: QuizState, questionsPlayed: number): void {
  quiz.currentQuestionId = undefined;
  quiz.totalScores = addScores(quiz.totalScores, quiz.roundScores);
  if (questionsPlayed >= 3) {
    for (const [userId, correct] of Object.entries(quiz.roundCorrect)) {
      if (correct === questionsPlayed) quiz.perfectRounds[userId] = (quiz.perfectRounds[userId] ?? 0) + 1;
    }
  }
  quiz.roundCorrect = {};
}

/**
 * Ranks a finished game. In the knockout formats the players still in finish ahead of everyone knocked out,
 * whatever their points, so the last one standing wins; each group is ranked by points.
 *
 * @param quiz - The quiz state.
 * @returns The final standings, best first.
 */
export function finalStandings(quiz: QuizState): RankedScore[] {
  if (FormatLives[quiz.format] === undefined) return rankScores(quiz.totalScores);

  const out = new Set(quiz.eliminated);
  const { stillIn = [], knockedOut = [] } = Object.groupBy(Object.entries(quiz.totalScores), ([userId]) =>
    out.has(userId) ? "knockedOut" : "stillIn",
  );
  const survivors = rankScores(Object.fromEntries(stillIn));
  const rest = rankScores(Object.fromEntries(knockedOut)).map((entry) => ({ ...entry, rank: entry.rank + survivors.length }));
  return [...survivors, ...rest];
}

/**
 * Finds players tied for first place with a positive score.
 *
 * @param quiz - The quiz state.
 * @returns The tied leaders, or an empty list when first place is clear.
 */
export function tiedLeaders(quiz: QuizState): string[] {
  // Knocked-out players cannot answer, so only those still in can be tied for first.
  const ranked = finalStandings(quiz).filter((entry) => entry.rank === 1 && entry.score > 0);
  return ranked.length > 1 ? ranked.map((entry) => entry.userId) : [];
}

/**
 * Whether a question can offer a 50:50 hint.
 *
 * @param question - The question.
 * @returns True for a choice or true/false question with more than three answers.
 */
function hasFiftyFifty(question: Question): boolean {
  const type = question.type ?? QuestionType.Choice;
  return (type === QuestionType.Choice || type === QuestionType.TrueFalse) && question.answers.length > 3;
}

/** A snapshot of a running quiz, kept as the orchestration's custom status for hints and the control panel. */
export interface LiveStatus {
  phase: "question" | "paused" | "between" | "finished";
  bankName: string;
  channelId: string;
  roundIndex: number;
  roundCount: number;
  roundName: string;
  questionNumber: number;
  questionCount: number;
  questionId?: string | undefined;
  question?: string | undefined;
  type?: string | undefined;
  answers?: { answerId: string; letter: string; text: string }[] | undefined;
  hint?: string | undefined;
  /** Two wrong answers to remove for a 50:50 hint. */
  fiftyFiftyAnswerIds?: string[] | undefined;
  endsAt?: number | undefined;
  answered: number;
  players: number;
  stillIn: number;
  leaders: { userId: string; score: number }[];
}

/**
 * Builds the live status for the current moment.
 *
 * @param quiz - The quiz state.
 * @param phase - What the quiz is doing.
 * @returns The status.
 */
export function liveStatus(quiz: QuizState, phase: LiveStatus["phase"]): LiveStatus {
  const round = quiz.rounds[quiz.roundIndex];
  const current = phase === "question" || phase === "paused" ? getCurrentQuestion(quiz) : undefined;
  const answers = current ? displayedAnswers(quiz, current.question) : [];
  const standings = rankScores(addScores(quiz.totalScores, phase === "finished" ? {} : quiz.roundScores));

  return {
    phase,
    bankName: quiz.bankName,
    channelId: quiz.channelId,
    roundIndex: quiz.roundIndex,
    roundCount: quiz.rounds.length,
    roundName: round?.name ?? "",
    questionNumber: current?.questionNumber ?? 0,
    questionCount: round?.questions.length ?? 0,
    questionId: current?.question.questionId,
    question: current?.question.question,
    type: current?.question.type ?? QuestionType.Choice,
    answers: answers.map((a, index) => ({ answerId: a.answerId, letter: String.fromCharCode(65 + index), text: a.answer })),
    hint: current?.question.hint,
    // A 50:50 only makes sense for picking one answer from four or more: with three it would leave only the right
    // one, and typed, number and order questions have no single right answer to keep.
    fiftyFiftyAnswerIds: current && hasFiftyFifty(current.question)
      ? current.question.answers
          .filter((a) => a.answerId !== current.question.correctAnswerId)
          .slice(0, 2)
          .map((a) => a.answerId)
      : undefined,
    endsAt: current ? quiz.questionEndsAt : undefined,
    answered: quiz.answers.length,
    players: quiz.players.length,
    stillIn: aliveCount(quiz),
    leaders: standings.slice(0, 10).map((entry) => ({ userId: entry.userId, score: entry.score })),
  };
}
