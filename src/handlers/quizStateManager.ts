import type { Question } from "../question.interfaces.ts";
import { EmbedBuilder } from "@discordjs/builders";
import { type APIMessage, type RESTPatchAPIWebhookWithTokenMessageJSONBody, Routes } from "discord-api-types/v10";
import { QuizImageStorage, scopedImageKey } from "../util/quizImageStorage.ts";
import { REST } from "@discordjs/rest";
import type { QuizState } from "./quizState.interfaces.ts";
import type { InterQuestionMessage } from "../quizConfig.interfaces.ts";
import { composeAnswerGrid } from "../util/answerImageComposer.ts";
import {
  buildFinalResultsMessage,
  buildQuestionMessage,
  buildRevealText,
  buildRoundResultsMessage,
  buildRoundStartMessage,
  buildSummaryMessage,
  buildTieBreakMessage,
  limitText,
  MaxEmbedDescription,
  type QuestionPhase,
} from "./quizMessages.ts";

/** What posting a question returns to the orchestrator. */
export interface PostedQuestion {
  /** The question message, so it can be updated and closed. */
  messageId: string;
  /** The picture it shows, so edits keep it. */
  imageUrl?: string | undefined;
}

/**
 * Finds the picture for a question: a grid of the answer pictures if it has any, otherwise its own picture.
 *
 * @param imageStorage - Where pictures are stored.
 * @param guildId - The guild playing the question.
 * @param question - The question.
 * @returns A link to the picture, or undefined.
 */
async function questionImageUrl(imageStorage: QuizImageStorage, guildId: string, question: Question): Promise<string | undefined> {
  if (question.answers.some((a) => a.imagePartitionKey)) {
    try {
      const gridBuffer: Buffer = await composeAnswerGrid(question.answers, guildId, question.questionId, imageStorage);
      const gridKey = scopedImageKey(guildId, `${question.questionId}-answer-grid`);
      await imageStorage.uploadImageBuffer(gridBuffer, "AnswerImage", `${gridKey}.jpg`);
      return await imageStorage.getPresignedUrl("AnswerImage", gridKey);
    } catch (error) {
      console.error(`Failed to compose answer grid: ${String(error)}`);
      return undefined;
    }
  }
  return question.imagePartitionKey ? await imageStorage.getQuestionImagePresignedUrl(guildId, question.questionId) : undefined;
}

/**
 * Posts a question with its answer buttons and live countdown.
 *
 * @param rest - The Discord REST client.
 * @param imageStorage - Where pictures are stored.
 * @param quiz - The quiz state, with the question current.
 * @param question - The question.
 * @param questionNumber - Its 1-based number in the round.
 * @returns The message ID and picture link.
 */
export async function postQuestion(
  rest: REST,
  imageStorage: QuizImageStorage,
  quiz: QuizState,
  question: Question,
  questionNumber: number,
): Promise<PostedQuestion> {
  const imageUrl = await questionImageUrl(imageStorage, quiz.guildId, question);
  const message = (await rest.post(Routes.channelMessages(quiz.channelId), {
    body: buildQuestionMessage(quiz, question, questionNumber, "open", imageUrl),
  })) as APIMessage;
  return { messageId: message.id, imageUrl };
}

/**
 * Edits the question message to a new phase, keeping its picture.
 *
 * @param rest - The Discord REST client.
 * @param quiz - The quiz state.
 * @param question - The question.
 * @param questionNumber - Its 1-based number.
 * @param phase - The phase to show.
 * @returns A promise that resolves when the message is edited.
 */
async function editQuestionMessage(
  rest: REST,
  quiz: QuizState,
  question: Question,
  questionNumber: number,
  phase: QuestionPhase,
): Promise<void> {
  if (!quiz.questionMessageId) return;
  await rest.patch(Routes.channelMessage(quiz.channelId, quiz.questionMessageId), {
    body: buildQuestionMessage(quiz, question, questionNumber, phase, quiz.questionImageUrl),
  });
}

/**
 * Refreshes the open question: its answer count, countdown, or paused state.
 *
 * @param rest - The Discord REST client.
 * @param quiz - The quiz state.
 * @param question - The question.
 * @param questionNumber - Its 1-based number.
 * @returns A promise that resolves when the message is edited.
 */
export async function updateQuestionStatus(
  rest: REST,
  quiz: QuizState,
  question: Question,
  questionNumber: number,
): Promise<void> {
  await editQuestionMessage(rest, quiz, question, questionNumber, quiz.paused ? "paused" : "open");
}

/**
 * Closes the question: buttons disabled, with how many picked each answer.
 *
 * @param rest - The Discord REST client.
 * @param quiz - The quiz state.
 * @param question - The question.
 * @param questionNumber - Its 1-based number.
 * @returns A promise that resolves when the message is edited.
 */
export async function closeQuestion(
  rest: REST,
  quiz: QuizState,
  question: Question,
  questionNumber: number,
): Promise<void> {
  await editQuestionMessage(rest, quiz, question, questionNumber, "closed");
}

/**
 * Posts the reveal: the right answer, how many got it, the explanation and its picture.
 *
 * @param rest - The Discord REST client.
 * @param imageStorage - Where pictures are stored.
 * @param question - The question to summarize.
 * @param quiz - The quiz state, with the question scored.
 * @param questionNumber - The 1-based question number.
 * @returns A promise that resolves when the summary is posted.
 */
export async function sendQuestionSummary(
  rest: REST,
  imageStorage: QuizImageStorage,
  question: Question,
  quiz: QuizState,
  questionNumber: number,
): Promise<void> {
  const explanationImage = question.explanationImagePartitionKey
    ? await imageStorage.getExplanationImagePresignedUrl(quiz.guildId, question.questionId)
    : undefined;
  await rest.post(Routes.channelMessages(quiz.channelId), {
    body: buildSummaryMessage(quiz, question, questionNumber, explanationImage),
  });
}

/**
 * Tells each player privately how they did, by editing the confirmation they got when they answered.
 * The interaction token authorises the edit, so the bot token is not sent.
 *
 * @param rest - The Discord REST client.
 * @param quiz - The quiz state, with the question scored.
 * @param question - The question.
 * @returns A promise that resolves when every confirmation is edited.
 */
export async function revealToPlayers(rest: REST, quiz: QuizState, question: Question): Promise<void> {
  await Promise.all(
    quiz.answers.map(async (answer) => {
      if (!answer.token || !answer.applicationId) return;
      try {
        await rest.patch(Routes.webhookMessage(answer.applicationId, answer.token, "@original"), {
          // The text quotes what the player typed, so none of its mentions may ping.
          body: {
            content: buildRevealText(quiz, question, answer),
            allowed_mentions: { parse: [] },
          } satisfies RESTPatchAPIWebhookWithTokenMessageJSONBody,
          auth: false,
        });
      } catch (error) {
        // An expired token or a dismissed message only loses this player's private note.
        console.warn(`Could not update ${answer.userId}'s answer confirmation: ${String(error)}`);
      }
    }),
  );
}

/**
 * Announces the start of the current round.
 *
 * @param rest - The Discord REST client.
 * @param quiz - The quiz state, with `roundIndex` set to the round starting.
 * @returns A promise that resolves when the message is posted.
 */
export async function postRoundStart(rest: REST, quiz: QuizState): Promise<void> {
  const round = quiz.rounds[quiz.roundIndex];
  const firstQuestion = round?.questions[0];
  if (!round || !firstQuestion) {
    return;
  }

  // A round without its own time uses each question's time; show the first question's as a guide.
  await rest.post(Routes.channelMessages(quiz.channelId), {
    body: buildRoundStartMessage(
      quiz.locale,
      round,
      quiz.roundIndex + 1,
      quiz.rounds.length,
      firstQuestion.questionShowTimeMs,
    ),
  });
}

/**
 * Posts the current round's scores, the game totals and team standings.
 *
 * @param rest - The Discord REST client.
 * @param quiz - The quiz state, with `totalScores` already including this round.
 * @returns A promise that resolves when the message is posted.
 */
export async function showRoundResults(rest: REST, quiz: QuizState): Promise<void> {
  if (!quiz.rounds[quiz.roundIndex]) {
    return;
  }

  await rest.post(Routes.channelMessages(quiz.channelId), { body: buildRoundResultsMessage(quiz) });
}

/**
 * Announces a tie-breaker between the players tied for first.
 *
 * @param rest - The Discord REST client.
 * @param quiz - The quiz state, with the tied players set.
 * @returns A promise that resolves when the message is posted.
 */
export async function postTieBreak(rest: REST, quiz: QuizState): Promise<void> {
  await rest.post(Routes.channelMessages(quiz.channelId), { body: buildTieBreakMessage(quiz) });
}

/**
 * Posts the end-of-game congratulations with the top three, teams and final standings.
 *
 * @param rest - The Discord REST client.
 * @param quiz - The finished quiz state.
 * @returns A promise that resolves when the message is posted.
 */
export async function showFinalResults(rest: REST, quiz: QuizState): Promise<void> {
  await rest.post(Routes.channelMessages(quiz.channelId), { body: buildFinalResultsMessage(quiz) });
}

/**
 * Posts a configured inter-question message embed with optional image to the channel.
 *
 * @param rest - The Discord REST client.
 * @param channelId - The channel to post the message to.
 * @param message - The inter-question message content.
 * @returns A promise that resolves when the message is posted.
 */
export async function postInterQuestionMessage(
  rest: REST,
  channelId: string,
  message: InterQuestionMessage,
): Promise<void> {
  const embed = new EmbedBuilder().setTitle("Did you know?").setDescription(limitText(message.content, MaxEmbedDescription));

  if (message.imageUrl) {
    embed.setImage(message.imageUrl);
  }

  await rest.post(Routes.channelMessages(channelId), {
    body: {
      embeds: [embed.toJSON()],
    },
  });
}
