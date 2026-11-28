import { type InvocationContext } from "@azure/functions";
import * as df from "durable-functions";
import type { ActivityHandler, OrchestrationContext, OrchestrationHandler, Task, TimerTask } from "durable-functions";
import { getCurrentQuestion, type QuizState } from "../handlers/quizState.interfaces.ts";
import { Config } from "../util/config.ts";
import {
  closeQuestion,
  type PostedQuestion,
  postInterQuestionMessage,
  postQuestion,
  postRoundStart,
  postTieBreak,
  revealToPlayers,
  sendQuestionSummary,
  showFinalResults,
  showRoundResults,
  updateQuestionStatus,
} from "../handlers/quizStateManager.ts";
import { isAnswerEvent } from "../handlers/answerEvent.interfaces.ts";
import { QuizAdvanceMode } from "../quizConfig.interfaces.ts";
import type { InterQuestionMessage } from "../quizConfig.interfaces.ts";
import { QuizEvent } from "../handlers/quizEvents.ts";
import {
  finishQuestion,
  finishRound,
  isKnockoutDecided,
  liveStatus,
  type LiveStatus,
  recordAnswer,
  startQuestion,
  tiedLeaders,
} from "../handlers/quizProgress.ts";
import { applyCorrection, isPlayerCorrection } from "../handlers/playerCorrection.ts";
import { judgeQuestion } from "../handlers/scoring.ts";
import { addScores } from "../handlers/scoreboard.ts";
import { Temporal } from "temporal-polyfill";
import { recordGame } from "../handlers/gameRecorder.ts";

/** How often the question message's answer count is refreshed while answers come in. */
export const StatusRefreshMs = 5000;

/** The most extra time one extend can add. */
const MaxExtendSeconds = 120;

/**
 * Keeps one task per external event name until the orchestrator has acted on it.
 *
 * Durable Functions hands a raised event to the oldest task still waiting for that name, so
 * creating a fresh wait in every phase would leave stale tasks that swallow later events.
 * Keeping a task until it is consumed also means an event raised while an activity runs
 * (a quizmaster pressing next during a summary) is acted on at the next wait, not lost.
 */
class EventWaits {
  private readonly tasks = new Map<QuizEvent, Task>();
  private readonly context: OrchestrationContext;

  /**
   * @param context - The orchestration context to create waits on.
   */
  public constructor(context: OrchestrationContext) {
    this.context = context;
  }

  /**
   * Returns the task for an event, creating one if the last was consumed.
   *
   * @param name - The event name.
   * @returns The task that completes when the event is raised.
   */
  public get(name: QuizEvent): Task {
    const existing = this.tasks.get(name);
    if (existing) {
      return existing;
    }

    const task = this.context.df.waitForExternalEvent(name);
    this.tasks.set(name, task);
    return task;
  }

  /**
   * Marks a completed task as handled, so the next {@link get} waits for a new event.
   *
   * @param task - The task that won a race.
   */
  public consume(task: unknown): void {
    for (const [name, pending] of this.tasks) {
      if (pending === task) {
        this.tasks.delete(name);
      }
    }
  }
}

/** How a timed wait ended. */
type WaitOutcome = "timer" | "next" | "skipRound" | "cancel";

/**
 * How often a game step is retried. Discord and storage have brief outages, and without a retry one failed call
 * would end the whole game. A post that went through just before its activity failed can appear twice, which is
 * better than a game that stops; recording a game skips work that was already saved, so it is safe to repeat.
 */
const StepRetry = new df.RetryOptions(2000, 3);

/**
 * Calls a game step, retrying it if it fails.
 *
 * @param context - The orchestration context.
 * @param name - The activity's name.
 * @param input - Its input.
 * @returns The activity task.
 */
function callStep(context: OrchestrationContext, name: string, input: unknown): Task {
  return context.df.callActivityWithRetry(name, StepRetry, input);
}

/**
 * The orchestration's current time in milliseconds; replay-safe.
 *
 * @param context - The orchestration context.
 * @returns Milliseconds since the epoch.
 */
function now(context: OrchestrationContext): number {
  return context.df.currentUtcDateTime.getTime();
}

/**
 * Starts a timer that fires at a given time.
 *
 * @param context - The orchestration context.
 * @param at - When it fires, in milliseconds since the epoch.
 * @returns The timer.
 */
function timerAt(context: OrchestrationContext, at: number): TimerTask {
  return context.df.createTimer(new Date(at));
}

/**
 * Applies a quizmaster's fix to a player, if the event carries a valid one, and shows the new standings.
 *
 * @param context - The orchestration context.
 * @param quiz - The quiz state, updated in place.
 * @param task - The completed correction event.
 * @param phase - What the quiz is doing, for the live status.
 */
function correctPlayer(context: OrchestrationContext, quiz: QuizState, task: Task, phase: LiveStatus["phase"]): void {
  const correction: unknown = task.result;
  if (isPlayerCorrection(correction)) {
    applyCorrection(quiz, correction);
    context.df.setCustomStatus(liveStatus(quiz, phase));
  }
}

/**
 * Waits for a timer, or for the quizmaster to move on, skip the round, or stop. Fixes to players are applied as
 * they arrive without ending the wait. A timer that does not win is cancelled so the orchestration can finish.
 *
 * @param context - The orchestration context.
 * @param waits - The shared event waits.
 * @param quiz - The quiz state, for fixes to players.
 * @param durationMs - How long the timer runs; `undefined` waits only for the quizmaster.
 * @yields The race between the timer and the quizmaster's events.
 * @returns How the wait ended.
 */
function* waitForQuizmaster(
  context: OrchestrationContext,
  waits: EventWaits,
  quiz: QuizState,
  durationMs: number | undefined,
): Generator<Task, WaitOutcome, unknown> {
  const timer = durationMs === undefined ? undefined : timerAt(context, now(context) + durationMs);

  for (;;) {
    const next = waits.get(QuizEvent.NextQuestion);
    const skipRound = waits.get(QuizEvent.SkipRound);
    const cancel = waits.get(QuizEvent.Cancel);
    const correct = waits.get(QuizEvent.Correct);
    // No question is open, so these do nothing now; taking them here stops them acting on the next question.
    const stray = [waits.get(QuizEvent.Pause), waits.get(QuizEvent.Resume), waits.get(QuizEvent.Extend)];
    const events = [next, skipRound, cancel, correct, ...stray];
    const winner: unknown = yield context.df.Task.any(timer ? [timer, ...events] : events);
    waits.consume(winner);

    if (winner === correct) {
      correctPlayer(context, quiz, correct, "between");
      continue;
    }
    if (stray.includes(winner as Task)) {
      continue;
    }

    if (timer && winner !== timer) {
      timer.cancel();
    }

    if (winner === cancel) return "cancel";
    if (winner === skipRound) return "skipRound";
    if (winner === next) return "next";
    return "timer";
  }
}

/**
 * Shows the current question until its time runs out or the quizmaster moves on. While it is open it records
 * answers and hints, refreshes the answer count, and lets the quizmaster add time or pause.
 *
 * @param context - The orchestration context.
 * @param waits - The shared event waits.
 * @param quiz - The quiz state, updated with the answers.
 * @param timeLimitMs - How long the question stays open.
 * @yields The races between the timers, players and the quizmaster's events, and status updates.
 * @returns How the question ended.
 */
function* runQuestion(
  context: OrchestrationContext,
  waits: EventWaits,
  quiz: QuizState,
  timeLimitMs: number,
): Generator<Task, WaitOutcome, unknown> {
  const openedAt = now(context);
  let pausedMs = 0;
  let endsAt = openedAt + timeLimitMs;
  let timer = timerAt(context, endsAt);
  let refresh = timerAt(context, openedAt + StatusRefreshMs);
  let reportedAnswers = 0;
  quiz.questionEndsAt = endsAt;

  for (;;) {
    const answer = waits.get(QuizEvent.Answer);
    const next = waits.get(QuizEvent.NextQuestion);
    const skipRound = waits.get(QuizEvent.SkipRound);
    const cancel = waits.get(QuizEvent.Cancel);
    const extend = waits.get(QuizEvent.Extend);
    const pause = waits.get(QuizEvent.Pause);
    const correct = waits.get(QuizEvent.Correct);
    // A resume while the question is running does nothing; taking it here stops it ending the next pause at once.
    const strayResume = waits.get(QuizEvent.Resume);
    const winner: unknown = yield context.df.Task.any([
      timer,
      refresh,
      answer,
      next,
      skipRound,
      cancel,
      extend,
      pause,
      correct,
      strayResume,
    ]);
    waits.consume(winner);

    if (winner === correct) {
      correctPlayer(context, quiz, correct, "question");
      continue;
    }

    if (winner === strayResume) {
      continue;
    }

    if (winner === answer) {
      const event: unknown = answer.result;
      if (isAnswerEvent(event)) {
        // Time the answer from when the player pressed, not when it reached the orchestrator, which may have been
        // busy; answers that arrive in the same batch would otherwise all look equally fast.
        const answeredAt = Math.min(event.answeredAtMs ?? now(context), now(context));
        recordAnswer(quiz, event, answeredAt - openedAt - pausedMs);
      }
      continue;
    }

    if (winner === refresh) {
      if (quiz.answers.length !== reportedAnswers) {
        reportedAnswers = quiz.answers.length;
        context.df.setCustomStatus(liveStatus(quiz, "question"));
        yield callStep(context,"UpdateQuestionStatus", quiz);
      }
      refresh = timerAt(context, now(context) + StatusRefreshMs);
      continue;
    }

    if (winner === extend) {
      const payload = extend.result as { seconds?: unknown } | undefined;
      const seconds = typeof payload?.seconds === "number" ? payload.seconds : 10;
      timer.cancel();
      endsAt += Math.min(Math.max(seconds, 1), MaxExtendSeconds) * 1000;
      quiz.questionEndsAt = endsAt;
      timer = timerAt(context, endsAt);
      context.df.setCustomStatus(liveStatus(quiz, "question"));
      yield callStep(context,"UpdateQuestionStatus", quiz);
      continue;
    }

    if (winner === pause) {
      timer.cancel();
      refresh.cancel();
      const pausedAt = now(context);
      const remaining = Math.max(endsAt - pausedAt, 1000);
      quiz.paused = true;
      context.df.setCustomStatus(liveStatus(quiz, "paused"));
      yield callStep(context,"UpdateQuestionStatus", quiz);

      const resume = waits.get(QuizEvent.Resume);
      const resumeNext = waits.get(QuizEvent.NextQuestion);
      const resumeSkip = waits.get(QuizEvent.SkipRound);
      const resumeCancel = waits.get(QuizEvent.Cancel);
      const resumed: unknown = yield context.df.Task.any([resume, resumeNext, resumeSkip, resumeCancel]);
      waits.consume(resumed);
      quiz.paused = false;
      if (resumed === resumeCancel) return "cancel";
      if (resumed === resumeSkip) return "skipRound";
      if (resumed === resumeNext) return "next";

      pausedMs += now(context) - pausedAt;
      endsAt = now(context) + remaining;
      quiz.questionEndsAt = endsAt;
      timer = timerAt(context, endsAt);
      refresh = timerAt(context, now(context) + StatusRefreshMs);
      context.df.setCustomStatus(liveStatus(quiz, "question"));
      yield callStep(context,"UpdateQuestionStatus", quiz);
      continue;
    }

    refresh.cancel();
    if (winner !== timer) {
      timer.cancel();
    }

    if (winner === cancel) return "cancel";
    if (winner === skipRound) return "skipRound";
    if (winner === next) return "next";
    return "timer";
  }
}

/**
 * Posts a question, runs it, closes it, and reveals the answer publicly and to each player privately.
 *
 * @param context - The orchestration context.
 * @param waits - The shared event waits.
 * @param quiz - The quiz state, with the question already started.
 * @param timeLimitMs - How long the question stays open.
 * @yields Activity calls and the question's races.
 * @returns How the question ended.
 */
function* playQuestion(
  context: OrchestrationContext,
  waits: EventWaits,
  quiz: QuizState,
  timeLimitMs: number,
): Generator<Task, WaitOutcome, unknown> {
  quiz.questionEndsAt = now(context) + timeLimitMs;
  const posted = (yield callStep(context,"PostQuestion", quiz)) as PostedQuestion | undefined;
  quiz.questionMessageId = posted?.messageId;
  quiz.questionImageUrl = posted?.imageUrl;
  context.df.setCustomStatus(liveStatus(quiz, "question"));

  const outcome: WaitOutcome = yield* runQuestion(context, waits, quiz, timeLimitMs);
  // Close it even when the quiz is stopped, so its buttons do not stay live for a game that has ended.
  yield callStep(context, "CloseQuestion", quiz);
  return outcome;
}

/**
 * Durable Functions orchestrator that runs a quiz game.
 *
 * Each round is announced, its questions are shown one at a time, and after each question the answer is revealed.
 * At the end of a round its scores are added to the game totals and both are posted. A tie for first can go to a
 * sudden-death question, and in the knockout formats the game ends once one player is left. Finally the
 * winners are congratulated and the game is recorded for leaderboards and history. In manual mode the quiz waits
 * for `/next_question` between questions and rounds; in auto mode it moves on after the summary time.
 *
 * @param context - The durable orchestration context.
 * @yields Control back to the durable framework between activity calls, timers and external events.
 */
export const QuizOrchestrator: OrchestrationHandler = function* (context: OrchestrationContext) {
  const quiz: QuizState = context.df.getInput();
  const waits = new EventWaits(context);
  const pauseMs = quiz.advanceMode === QuizAdvanceMode.Manual ? undefined : quiz.summaryDurationMs;
  let questionsShown = 0;
  let gameDecided = false;
  let skipNextRound = false;

  for (let roundIndex = 0; roundIndex < quiz.rounds.length && !gameDecided; roundIndex++) {
    const round = quiz.rounds[roundIndex];
    if (!round || round.questions.length === 0) {
      continue;
    }
    if (skipNextRound) {
      // /skip_round in the pause after a round's results skips the round that was about to start.
      skipNextRound = false;
      continue;
    }

    quiz.roundIndex = roundIndex;
    quiz.roundScores = {};
    yield callStep(context,"PostRoundStart", quiz);
    let questionsPlayed = 0;

    for (let questionIndex = 0; questionIndex < round.questions.length; questionIndex++) {
      const question = round.questions[questionIndex];
      if (!question?.question) {
        continue;
      }

      startQuestion(quiz, question);
      const timeLimitMs = round.questionTimeMs ?? question.questionShowTimeMs;
      const outcome: WaitOutcome = yield* playQuestion(context, waits, quiz, timeLimitMs);
      if (outcome === "cancel") {
        return;
      }

      finishQuestion(quiz, question, timeLimitMs, round.pointsMultiplier ?? 1);
      questionsPlayed++;
      questionsShown++;
      yield callStep(context,"SendQuestionSummary", quiz);
      if (quiz.answers.some((a) => a.token)) {
        yield callStep(context,"RevealToPlayers", quiz);
      }

      gameDecided = isKnockoutDecided(quiz);
      if (outcome === "skipRound" || gameDecided || questionIndex === round.questions.length - 1) {
        break;
      }

      // The messages take turns; with none, the slice is empty and nothing is posted.
      const turn = (questionsShown - 1) % quiz.interQuestionMessages.length;
      for (const message of quiz.interQuestionMessages.slice(turn, turn + 1)) {
        yield callStep(context,"PostInterQuestionMessage", { channelId: quiz.channelId, message });
      }

      context.df.setCustomStatus(liveStatus(quiz, "between"));
      const pause: WaitOutcome = yield* waitForQuizmaster(context, waits, quiz, pauseMs);
      if (pause === "cancel") {
        return;
      }
      if (pause === "skipRound") {
        break;
      }
    }

    finishRound(quiz, questionsPlayed);
    yield callStep(context,"ShowRoundResults", quiz);
    // The round is now in the totals; clear it so the live standings and score fixes do not count it twice.
    quiz.roundScores = {};
    context.df.setCustomStatus(liveStatus(quiz, "between"));

    const isLastRound = roundIndex === quiz.rounds.length - 1;
    if (!isLastRound && !gameDecided) {
      // Give players time to read the round results before the next round starts.
      const pause: WaitOutcome = yield* waitForQuizmaster(context, waits, quiz, pauseMs);
      if (pause === "cancel") {
        return;
      }
      skipNextRound = pause === "skipRound";
    }
  }

  const leaders = quiz.rules.tieBreaker ? tiedLeaders(quiz) : [];
  const decider = quiz.spareQuestions[0];
  if (leaders.length > 1 && !decider) {
    // Every question was played, so there is none left to break the tie; the final results say so.
    quiz.tieUnbroken = "noQuestion";
  }
  if (leaders.length > 1 && decider) {
    quiz.onlyUserIds = leaders;
    startQuestion(quiz, decider);
    yield callStep(context,"PostTieBreak", quiz);
    const outcome: WaitOutcome = yield* playQuestion(context, waits, quiz, decider.questionShowTimeMs);
    if (outcome === "cancel") {
      return;
    }

    // Sudden death: the fastest right answer wins one extra point, which settles first place.
    const right = new Set(judgeQuestion(decider, quiz.answers, quiz.displayOrders[decider.questionId]));
    const winner = quiz.answers.filter((a) => right.has(a.userId)).sort((a, b) => a.elapsedMs - b.elapsedMs)[0];
    quiz.correctUsersForQuestion = [...right];
    if (winner) {
      quiz.tieBreakWinner = winner.userId;
      quiz.totalScores = addScores(quiz.totalScores, { [winner.userId]: 1 });
    } else {
      quiz.tieUnbroken = "nobodyRight";
    }
    yield callStep(context,"SendQuestionSummary", quiz);
    quiz.onlyUserIds = undefined;
  }

  quiz.currentQuestionId = undefined;
  // Fixed here, so recording the game again after a retry writes the same history entry.
  quiz.endedAt = Temporal.Instant.fromEpochMilliseconds(now(context)).toString();
  yield callStep(context,"ShowFinalResults", quiz);
  context.df.setCustomStatus(liveStatus(quiz, "finished"));
  yield callStep(context,"RecordGame", quiz);
};

df.app.orchestration("QuizOrchestrator", QuizOrchestrator);

/**
 * Prepares the shared Discord and storage clients for an activity.
 *
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves when {@link Config} is ready.
 */
async function initializeActivity(context: InvocationContext): Promise<void> {
  await Config.initialize(df.getClient(context));
}

/**
 * Runs a step the game can do without, logging a failure instead of failing the activity: an unrefreshed answer
 * count or a missed private reveal must not end the whole game.
 *
 * @param name - The step, for the log.
 * @param work - The step.
 * @returns A promise that resolves when the step has run or failed.
 */
async function bestEffort(name: string, work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (error) {
    console.error(`${name} failed; the game carries on: ${String(error)}`);
  }
}

/**
 * Durable Functions activity that announces the current round.
 *
 * @param input - The quiz state.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves when the announcement is posted.
 */
export const PostRoundStart: ActivityHandler = async (input: QuizState, context: InvocationContext): Promise<void> => {
  await initializeActivity(context);
  await postRoundStart(Config.rest, input);
};

/**
 * Durable Functions activity that posts the current question with its answer buttons.
 *
 * @param input - The quiz state.
 * @param context - The Azure Functions invocation context.
 * @returns The ID of the question's message, so it can be updated and closed.
 */
export const PostQuestion: ActivityHandler = async (
  input: QuizState,
  context: InvocationContext,
): Promise<PostedQuestion | undefined> => {
  await initializeActivity(context);
  const current = getCurrentQuestion(input);
  if (!current) {
    console.error(`Question ${input.currentQuestionId} is not in round ${input.roundIndex + 1}`);
    return undefined;
  }

  return await postQuestion(Config.rest, Config.imageStorage, input, current.question, current.questionNumber);
};

/**
 * Durable Functions activity that refreshes the question message's answer count, countdown or paused state.
 *
 * @param input - The quiz state.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves when the message is updated.
 */
export const UpdateQuestionStatus: ActivityHandler = async (
  input: QuizState,
  context: InvocationContext,
): Promise<void> => {
  await initializeActivity(context);
  const current = getCurrentQuestion(input);
  if (current) {
    await bestEffort("UpdateQuestionStatus", () =>
      updateQuestionStatus(Config.rest, input, current.question, current.questionNumber),
    );
  }
};

/**
 * Durable Functions activity that closes the question: buttons off, and how many picked each answer.
 *
 * @param input - The quiz state.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves when the message is updated.
 */
export const CloseQuestion: ActivityHandler = async (input: QuizState, context: InvocationContext): Promise<void> => {
  await initializeActivity(context);
  const current = getCurrentQuestion(input);
  if (current) {
    await bestEffort("CloseQuestion", () => closeQuestion(Config.rest, input, current.question, current.questionNumber));
  }
};

/**
 * Durable Functions activity that reveals the answer and how many got it right.
 *
 * @param input - The quiz state.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves when the summary has been sent.
 */
export const SendQuestionSummary: ActivityHandler = async (
  input: QuizState,
  context: InvocationContext,
): Promise<void> => {
  await initializeActivity(context);
  const current = getCurrentQuestion(input);
  if (!current) {
    console.error(`Question ${input.currentQuestionId} is not in round ${input.roundIndex + 1}`);
    return;
  }

  await sendQuestionSummary(Config.rest, Config.imageStorage, current.question, input, current.questionNumber);
};

/**
 * Durable Functions activity that tells each player privately how they did, by editing their answer confirmation.
 *
 * @param input - The quiz state.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves when every confirmation is edited.
 */
export const RevealToPlayers: ActivityHandler = async (input: QuizState, context: InvocationContext): Promise<void> => {
  await initializeActivity(context);
  const current = getCurrentQuestion(input);
  if (current) {
    await bestEffort("RevealToPlayers", () => revealToPlayers(Config.rest, input, current.question));
  }
};

/** Input shape for the PostInterQuestionMessage activity. */
interface InterQuestionMessageInput {
  channelId: string;
  message: InterQuestionMessage;
}

/**
 * Durable Functions activity that posts an inter-question message (e.g. trivia facts) to the quiz channel.
 *
 * @param input - The channel ID and message content to post.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves when the message has been posted.
 */
export const PostInterQuestionMessage: ActivityHandler = async (
  input: InterQuestionMessageInput,
  context: InvocationContext,
): Promise<void> => {
  await initializeActivity(context);
  await bestEffort("PostInterQuestionMessage", () => postInterQuestionMessage(Config.rest, input.channelId, input.message));
};

/**
 * Durable Functions activity that posts the round's scores and the game totals.
 *
 * @param input - The quiz state.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves when the results are posted.
 */
export const ShowRoundResults: ActivityHandler = async (input: QuizState, context: InvocationContext): Promise<void> => {
  await initializeActivity(context);
  await showRoundResults(Config.rest, input);
};

/**
 * Durable Functions activity that announces a tie-breaker.
 *
 * @param input - The quiz state, with the tied players as its only players.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves when the announcement is posted.
 */
export const PostTieBreak: ActivityHandler = async (input: QuizState, context: InvocationContext): Promise<void> => {
  await initializeActivity(context);
  await postTieBreak(Config.rest, input);
};

/**
 * Durable Functions activity that congratulates the winners and posts the final standings.
 *
 * @param input - The finished quiz state.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves when the results are posted.
 */
export const ShowFinalResults: ActivityHandler = async (input: QuizState, context: InvocationContext): Promise<void> => {
  await initializeActivity(context);
  await showFinalResults(Config.rest, input);
};

/**
 * Durable Functions activity that saves the game: stats and leaderboards, achievements, history, and the winner role.
 *
 * @param input - The finished quiz state.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves when the game is recorded.
 */
export const RecordGame: ActivityHandler = async (input: QuizState, context: InvocationContext): Promise<void> => {
  await initializeActivity(context);
  await recordGame(input);
};

/** The quiz's activities, by the name the orchestrator calls them with. */
const Activities: Record<string, ActivityHandler> = {
  PostRoundStart,
  PostQuestion,
  UpdateQuestionStatus,
  CloseQuestion,
  SendQuestionSummary,
  RevealToPlayers,
  PostInterQuestionMessage,
  ShowRoundResults,
  PostTieBreak,
  ShowFinalResults,
  RecordGame,
};

// Each activity reads the Durable client to set up Config, and getClient only works with the input registered.
for (const [name, handler] of Object.entries(Activities)) {
  df.app.activity(name, { handler, extraInputs: [df.input.durableClient()] });
}
