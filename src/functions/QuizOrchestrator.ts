import { type InvocationContext } from "@azure/functions";
import * as df from "durable-functions";
import type {
  ActivityHandler,
  OrchestrationContext,
  OrchestrationHandler,
  Task,
  TimerTask,
} from "durable-functions";
import { getCurrentQuestion, type QuizState } from "../handlers/quizState.interfaces.js";
import { Config } from "../util/config.js";
import {
  postInterQuestionMessage,
  postQuestion,
  postRoundStart,
  sendQuestionSummary,
  showFinalResults,
  showRoundResults,
} from "../handlers/quizStateManager.js";
import { isAnswerEvent } from "../handlers/answerEvent.interfaces.js";
import { QuizAdvanceMode } from "../quizConfig.interfaces.js";
import type { InterQuestionMessage } from "../quizConfig.interfaces.js";
import { addScores } from "../handlers/scoreboard.js";
import { QuizEvent } from "../handlers/quizEvents.js";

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
 * Waits for a timer, or for the quizmaster to move on, skip the round, or stop.
 * A timer that does not win is cancelled so the orchestration can finish.
 *
 * @param context - The orchestration context.
 * @param waits - The shared event waits.
 * @param durationMs - How long the timer runs; `undefined` waits only for the quizmaster.
 * @yields The race between the timer and the quizmaster's events.
 * @returns How the wait ended.
 */
function* waitForQuizmaster(
  context: OrchestrationContext,
  waits: EventWaits,
  durationMs: number | undefined,
): Generator<Task, WaitOutcome, unknown> {
  const timer: TimerTask | undefined =
    durationMs === undefined
      ? undefined
      : context.df.createTimer(new Date(context.df.currentUtcDateTime.getTime() + durationMs));
  const next = waits.get(QuizEvent.NextQuestion);
  const skipRound = waits.get(QuizEvent.SkipRound);
  const cancel = waits.get(QuizEvent.Cancel);

  const winner: unknown = yield context.df.Task.any(
    timer ? [timer, next, skipRound, cancel] : [next, skipRound, cancel],
  );
  waits.consume(winner);

  if (timer && winner !== timer) {
    timer.cancel();
  }

  if (winner === cancel) return "cancel";
  if (winner === skipRound) return "skipRound";
  if (winner === next) return "next";
  return "timer";
}

/**
 * Shows the current question until its time runs out or the quizmaster moves on, scoring answers as they arrive.
 * Each user's first answer counts; a correct answer scores one point in the current round.
 *
 * @param context - The orchestration context.
 * @param waits - The shared event waits.
 * @param quiz - The quiz state, updated with the answers.
 * @param questionTimeMs - How long the question stays open.
 * @yields The race between the question timer, answers and the quizmaster's events.
 * @returns How the question ended.
 */
function* runQuestion(
  context: OrchestrationContext,
  waits: EventWaits,
  quiz: QuizState,
  questionTimeMs: number,
): Generator<Task, WaitOutcome, unknown> {
  const current = getCurrentQuestion(quiz);
  const answerIds = new Set(current?.question.answers.map((a) => a.answerId));
  const timer = context.df.createTimer(
    new Date(context.df.currentUtcDateTime.getTime() + questionTimeMs),
  );

  for (;;) {
    const answer = waits.get(QuizEvent.Answer);
    const next = waits.get(QuizEvent.NextQuestion);
    const skipRound = waits.get(QuizEvent.SkipRound);
    const cancel = waits.get(QuizEvent.Cancel);
    const winner: unknown = yield context.df.Task.any([timer, answer, next, skipRound, cancel]);
    waits.consume(winner);

    if (winner === answer) {
      const event: unknown = answer.result;
      // An answer for an earlier question (raised just before it closed) has an answer ID this question does not have.
      if (
        isAnswerEvent(event) &&
        answerIds.has(event.selectedAnswerId) &&
        !quiz.answeredUsersForQuestion.includes(event.userId)
      ) {
        quiz.answeredUsersForQuestion.push(event.userId);
        const isCorrect = current?.question.correctAnswerId === event.selectedAnswerId;
        if (isCorrect) {
          quiz.correctUsersForQuestion.push(event.userId);
        }
        quiz.roundScores[event.userId] = (quiz.roundScores[event.userId] ?? 0) + (isCorrect ? 1 : 0);
      }
      continue;
    }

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
 * Durable Functions orchestrator that runs a quiz game.
 *
 * Each round is announced, its questions are shown one at a time, and after each question the answer
 * is revealed. At the end of a round the round scores are added to the game totals and both are posted.
 * After the last round the winners are congratulated. In manual mode the quiz waits for `/next_question`
 * between questions and rounds; in auto mode it moves on after the summary time.
 *
 * @param context - The durable orchestration context.
 * @yields Control back to the durable framework between activity calls, timers and external events.
 */
export const QuizOrchestrator: OrchestrationHandler = function* (context: OrchestrationContext) {
  const quiz: QuizState = context.df.getInput();
  const waits = new EventWaits(context);
  const pauseMs = quiz.advanceMode === QuizAdvanceMode.Manual ? undefined : quiz.summaryDurationMs;
  let questionsShown = 0;

  for (let roundIndex = 0; roundIndex < quiz.rounds.length; roundIndex++) {
    const round = quiz.rounds[roundIndex];
    if (!round || round.questions.length === 0) {
      continue;
    }

    quiz.roundIndex = roundIndex;
    quiz.roundScores = {};
    yield context.df.callActivity("PostRoundStart", quiz);

    for (let questionIndex = 0; questionIndex < round.questions.length; questionIndex++) {
      const question = round.questions[questionIndex];
      if (!question?.question) {
        continue;
      }

      quiz.currentQuestionId = question.questionId;
      quiz.answeredUsersForQuestion = [];
      quiz.correctUsersForQuestion = [];
      yield context.df.callActivity("PostQuestion", quiz);

      const outcome: WaitOutcome = yield* runQuestion(
        context,
        waits,
        quiz,
        round.questionTimeMs ?? question.questionShowTimeMs,
      );
      if (outcome === "cancel") {
        return;
      }

      yield context.df.callActivity("SendQuestionSummary", quiz);
      questionsShown++;
      if (outcome === "skipRound") {
        break;
      }

      const isLastInRound = questionIndex === round.questions.length - 1;
      if (isLastInRound) {
        break;
      }

      if (quiz.interQuestionMessages.length > 0) {
        const message: InterQuestionMessage | undefined =
          quiz.interQuestionMessages[(questionsShown - 1) % quiz.interQuestionMessages.length];
        if (message) {
          yield context.df.callActivity("PostInterQuestionMessage", {
            channelId: quiz.channelId,
            message,
          });
        }
      }

      const pause: WaitOutcome = yield* waitForQuizmaster(context, waits, pauseMs);
      if (pause === "cancel") {
        return;
      }
      if (pause === "skipRound") {
        break;
      }
    }

    quiz.currentQuestionId = undefined;
    quiz.totalScores = addScores(quiz.totalScores, quiz.roundScores);
    yield context.df.callActivity("ShowRoundResults", quiz);

    const isLastRound = roundIndex === quiz.rounds.length - 1;
    if (!isLastRound) {
      // Give players time to read the round results before the next round starts.
      const pause: WaitOutcome = yield* waitForQuizmaster(context, waits, pauseMs);
      if (pause === "cancel") {
        return;
      }
    }
  }

  yield context.df.callActivity("ShowFinalResults", quiz);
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
 * Durable Functions activity that announces the current round.
 *
 * @param input - The quiz state.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves when the announcement is posted.
 */
export const PostRoundStart: ActivityHandler = async (
  input: QuizState,
  context: InvocationContext,
): Promise<void> => {
  await initializeActivity(context);
  await postRoundStart(Config.rest, input);
};

/**
 * Durable Functions activity that posts the current question with its answer buttons.
 *
 * @param input - The quiz state.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves when the question has been posted.
 */
export const PostQuestion: ActivityHandler = async (
  input: QuizState,
  context: InvocationContext,
): Promise<void> => {
  await initializeActivity(context);
  const current = getCurrentQuestion(input);
  if (!current) {
    console.error(`Question ${input.currentQuestionId} is not in round ${input.roundIndex + 1}`);
    return;
  }

  await postQuestion(
    Config.rest,
    Config.imageStorage,
    input.channelId,
    context.invocationId,
    current.question,
  );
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

  await sendQuestionSummary(
    Config.rest,
    Config.imageStorage,
    current.question,
    input,
    current.questionNumber,
  );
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
  await postInterQuestionMessage(Config.rest, input.channelId, input.message);
};

/**
 * Durable Functions activity that posts the round's scores and the game totals.
 *
 * @param input - The quiz state.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves when the results are posted.
 */
export const ShowRoundResults: ActivityHandler = async (
  input: QuizState,
  context: InvocationContext,
): Promise<void> => {
  await initializeActivity(context);
  await showRoundResults(Config.rest, input);
};

/**
 * Durable Functions activity that congratulates the winners and posts the final standings.
 *
 * @param input - The finished quiz state.
 * @param context - The Azure Functions invocation context.
 * @returns A promise that resolves when the results are posted.
 */
export const ShowFinalResults: ActivityHandler = async (
  input: QuizState,
  context: InvocationContext,
): Promise<void> => {
  await initializeActivity(context);
  await showFinalResults(Config.rest, input);
};

df.app.activity("PostRoundStart", { handler: PostRoundStart });
df.app.activity("PostQuestion", { handler: PostQuestion });
df.app.activity("SendQuestionSummary", { handler: SendQuestionSummary });
df.app.activity("PostInterQuestionMessage", { handler: PostInterQuestionMessage });
df.app.activity("ShowRoundResults", { handler: ShowRoundResults });
df.app.activity("ShowFinalResults", { handler: ShowFinalResults });
