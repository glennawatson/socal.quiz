import {
  type APIActionRowComponent,
  type APIAllowedMentions,
  type APIButtonComponentWithCustomId,
  type APIComponentInContainer,
  type APIContainerComponent,
  type APIEmbed,
  ButtonStyle,
  ComponentType,
  MessageFlags,
  type RESTPostAPIChannelMessageJSONBody,
  SeparatorSpacingSize,
} from "discord-api-types/v10";
import { type Question, QuestionType } from "../question.interfaces.ts";
import { QuizFormat } from "../quizConfig.interfaces.ts";
import { displayedAnswers, type QuizRound, type QuizState, type RecordedAnswer, type Scoreboard } from "./quizState.interfaces.ts";
import { rankScores, type RankedScore } from "./scoreboard.ts";
import { finalStandings } from "./quizProgress.ts";
import { parseOrderGuess } from "./scoring.ts";
import { joinNames, points, t } from "./i18n.ts";

/** Accent colours for the quiz's messages. */
const Colour = {
  Round: 0x5865f2,
  Results: 0x57f287,
  Winner: 0xfee75c,
  Question: 0x6d4aff,
  Closed: 0x4f545c,
} as const satisfies Record<string, number>;

const Medals = ["🥇", "🥈", "🥉"] as const;

/** Discord allows at most 4000 characters across a message's text displays. */
const MaxLeaderboardLines = 25;

/** Discord button labels hold at most 80 characters. */
const MaxButtonLabel = 80;

/** Discord allows five buttons in a row and five rows in a message. */
const ButtonsPerRow = 5;

/** Discord rejects an embed description longer than this. */
export const MaxEmbedDescription = 4096;

/** Discord rejects a Components V2 message whose text displays add up to more than this. */
export const MaxV2Text = 4000;

/** Discord rejects message content longer than this. */
export const MaxContent = 2000;

/** How much of a player's typed answer the private reveal quotes. */
const MaxQuotedAnswer = 200;

/**
 * Cuts text to a length Discord accepts, ending with an ellipsis when it was cut.
 *
 * @param value - The text.
 * @param max - The most characters allowed.
 * @returns The text, cut if needed.
 */
export function limitText(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

/**
 * Joins as many whole lines as fit in a length, ending with a note that counts the lines that did not fit.
 *
 * @param lines - The lines, in order of importance.
 * @param max - The most characters allowed.
 * @param more - Builds the note from the number of lines that did not fit.
 * @returns The joined lines.
 */
export function fitLines(lines: readonly string[], max: number, more: (hidden: number) => string): string {
  const kept: string[] = [];
  let length = 0;
  for (const [index, line] of lines.entries()) {
    const remaining = lines.length - index - 1;
    // Keep room for the note in case the lines after this one do not fit.
    const reserve = remaining > 0 ? more(remaining).length + 1 : 0;
    if (length + line.length + 1 + reserve > max) {
      return [...kept, more(lines.length - index)].join("\n");
    }
    kept.push(line);
    length += line.length + 1;
  }
  return kept.join("\n");
}

/** What the question message shows. */
export type QuestionPhase = "open" | "paused" | "closed";

/** A question post: one embed and rows of buttons. Posting and editing take the same body. */
export interface QuestionMessageBody {
  embeds: APIEmbed[];
  components: APIActionRowComponent<APIButtonComponentWithCustomId>[];
  allowed_mentions: APIAllowedMentions;
}

/**
 * The letter for an answer slot.
 *
 * @param index - The 0-based slot.
 * @returns "A" for 0, "B" for 1, and so on.
 */
export function letter(index: number): string {
  return String.fromCharCode(65 + index);
}

/**
 * Builds a Components V2 message body from one container.
 *
 * @param accentColour - The container's accent colour.
 * @param components - The container's components.
 * @param mentionedUserIds - Users the message may ping. Everyone else is shown without a ping.
 * @returns The channel message body.
 */
function containerMessage(
  accentColour: number,
  components: APIComponentInContainer[],
  mentionedUserIds: string[] = [],
): RESTPostAPIChannelMessageJSONBody {
  const container: APIContainerComponent = { type: ComponentType.Container, accent_color: accentColour, components };
  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
    // Discord accepts at most 100 user IDs here.
    allowed_mentions: { users: mentionedUserIds.slice(0, 100) },
  };
}

/**
 * Creates a text display component.
 *
 * @param content - Markdown text.
 * @returns The text display.
 */
function text(content: string): APIComponentInContainer {
  return { type: ComponentType.TextDisplay, content };
}

/**
 * Creates a divider line.
 *
 * @returns The separator.
 */
function divider(): APIComponentInContainer {
  return { type: ComponentType.Separator, divider: true, spacing: SeparatorSpacingSize.Small };
}

/**
 * Formats a scoreboard as one line per player, highest first.
 *
 * @param locale - The language.
 * @param scores - The scoreboard to show.
 * @returns The leaderboard lines, or a note that nobody scored.
 */
export function formatLeaderboard(locale: string, scores: Scoreboard): string {
  return formatStandings(locale, rankScores(scores));
}

/**
 * Formats ranked standings as one line per player.
 *
 * @param locale - The language.
 * @param ranked - The standings, best first.
 * @returns The leaderboard lines, or a note that nobody scored.
 */
export function formatStandings(locale: string, ranked: readonly RankedScore[]): string {
  if (ranked.length === 0) {
    return t(locale, "nobodyAnswered");
  }

  const lines = ranked
    .slice(0, MaxLeaderboardLines)
    .map((entry) => `**${entry.rank}.** <@${entry.userId}> — ${points(locale, entry.score)}`);
  const hidden = ranked.length - MaxLeaderboardLines;
  return hidden > 0 ? `${lines.join("\n")}\n${t(locale, "andMore", { count: hidden })}` : lines.join("\n");
}

/**
 * Works out team standings: each team's score is the average of its members' totals.
 *
 * @param quiz - The quiz state.
 * @param scores - The scores to average.
 * @returns Team role ID to average score, for teams with at least one player.
 */
export function teamScores(quiz: QuizState, scores: Scoreboard): Scoreboard {
  const members = Map.groupBy(Object.entries(quiz.teams), ([, teamId]) => teamId);
  return Object.fromEntries(
    members
      .entries()
      .map(([teamId, list]) => [teamId, Math.round(list.reduce((sum, [userId]) => sum + (scores[userId] ?? 0), 0) / list.length)]),
  );
}

/**
 * Formats team standings, naming each team by its Discord role.
 *
 * @param locale - The language.
 * @param scores - Team role ID to score.
 * @returns One line per team, highest first.
 */
export function formatTeamStandings(locale: string, scores: Scoreboard): string {
  return rankScores(scores)
    .map((entry) => `**${entry.rank}.** <@&${entry.userId}> — ${points(locale, entry.score)}`)
    .join("\n");
}

/**
 * Builds the message posted when a round starts.
 *
 * @param locale - The language.
 * @param round - The round starting.
 * @param roundNumber - The 1-based round number.
 * @param roundCount - How many rounds the game has.
 * @param defaultQuestionTimeMs - The question time used when the round does not set one.
 * @returns The channel message body.
 */
export function buildRoundStartMessage(
  locale: string,
  round: QuizRound,
  roundNumber: number,
  roundCount: number,
  defaultQuestionTimeMs: number,
): RESTPostAPIChannelMessageJSONBody {
  const seconds = Math.round((round.questionTimeMs ?? defaultQuestionTimeMs) / 1000);
  const count = round.questions.length;
  const components = [
    text(`## ${t(locale, "roundStart", { number: roundNumber, count: roundCount, name: round.name })}`),
    text(
      t(locale, "roundIntro", {
        questions: count,
        questionsWord: t(locale, count === 1 ? "question" : "questions"),
        seconds,
      }),
    ),
  ];
  const multiplier = round.pointsMultiplier ?? 1;
  if (multiplier !== 1) {
    components.push(text(`**${t(locale, "doublePoints", { multiplier })}**`));
  }
  return containerMessage(Colour.Round, components);
}

/**
 * Builds the message posted at the end of a round, with the round's scores, the game totals and team standings.
 *
 * @param quiz - The quiz state, with the totals already including the round.
 * @returns The channel message body.
 */
export function buildRoundResultsMessage(quiz: QuizState): RESTPostAPIChannelMessageJSONBody {
  const round = quiz.rounds[quiz.roundIndex];
  const components = [
    text(`## ${t(quiz.locale, "roundResults", { number: quiz.roundIndex + 1, name: round?.name ?? "" })}`),
    text(formatLeaderboard(quiz.locale, quiz.roundScores)),
    divider(),
    text(`### ${t(quiz.locale, "gameTotals")}`),
    text(formatLeaderboard(quiz.locale, quiz.totalScores)),
  ];
  const teams = teamScores(quiz, quiz.totalScores);
  if (Object.keys(teams).length > 0) {
    components.push(divider(), text(`### ${t(quiz.locale, "teamTotals")}\n${formatTeamStandings(quiz.locale, teams)}`));
  }
  return containerMessage(Colour.Results, components);
}

/**
 * Builds the end-of-game message: congratulations, the top three, team standings and the final standings.
 * The top three are pinged; nobody else is.
 *
 * @param quiz - The finished quiz state.
 * @returns The channel message body.
 */
export function buildFinalResultsMessage(quiz: QuizState): RESTPostAPIChannelMessageJSONBody {
  const { locale, totalScores } = quiz;
  // In the knockout formats the last one standing wins, so the standings are not just the points.
  const standings = finalStandings(quiz);
  const podium = standings.filter((entry) => entry.rank <= 3 && entry.score > 0);
  if (podium.length === 0) {
    return containerMessage(Colour.Winner, [text(`## ${t(locale, "quizOver")}`), text(t(locale, "nobodyScored"))]);
  }

  // The podium only holds ranks 1 to 3, one medal each.
  const podiumLines = podium.map(
    (entry) => `${Medals.slice(entry.rank - 1, entry.rank).join("")} <@${entry.userId}> — ${points(locale, entry.score)}`,
  );
  const winners = podium.filter((entry) => entry.rank === 1).map((entry) => `<@${entry.userId}>`);
  const components = [
    text(`## ${t(locale, "congratulations")}`),
    text(t(locale, winners.length === 1 ? "winnerOne" : "winnerMany", { names: joinNames(locale, winners) })),
  ];
  if (quiz.tieUnbroken) {
    components.push(text(t(locale, quiz.tieUnbroken === "noQuestion" ? "tieNoQuestion" : "tieNobodyRight")));
  }
  components.push(divider(), text(`### ${t(locale, "topThree")}\n${podiumLines.join("\n")}`));
  const teams = teamScores(quiz, totalScores);
  if (Object.keys(teams).length > 0) {
    components.push(divider(), text(`### ${t(locale, "teamTotals")}\n${formatTeamStandings(locale, teams)}`));
  }
  components.push(divider(), text(`### ${t(locale, "finalStandings")}\n${formatStandings(locale, standings)}`));
  return containerMessage(Colour.Winner, components, podium.map((entry) => entry.userId));
}

/**
 * Builds the tie-breaker announcement.
 *
 * @param quiz - The quiz state, with the tied players as {@link QuizState.onlyUserIds}.
 * @returns The channel message body.
 */
export function buildTieBreakMessage(quiz: QuizState): RESTPostAPIChannelMessageJSONBody {
  const tied = quiz.onlyUserIds ?? [];
  return containerMessage(
    Colour.Winner,
    [
      text(`## ${t(quiz.locale, "tieBreakTitle")}`),
      text(t(quiz.locale, "tieBreakIntro", { names: joinNames(quiz.locale, tied.map((id) => `<@${id}>`)) })),
    ],
    tied,
  );
}

/**
 * Whether a question is answered with buttons rather than by typing.
 *
 * @param question - The question.
 * @returns True for choice and true/false questions.
 */
export function isButtonQuestion(question: Question): boolean {
  const type = question.type ?? QuestionType.Choice;
  return type === QuestionType.Choice || type === QuestionType.TrueFalse;
}

/**
 * Shortens text to fit a button label.
 *
 * @param label - The full label.
 * @returns The label, cut with an ellipsis if it is too long.
 */
function fitLabel(label: string): string {
  return label.length <= MaxButtonLabel ? label : `${label.slice(0, MaxButtonLabel - 1)}…`;
}

/**
 * Builds the question's buttons. Open: one per answer (with its text), wager copies when wagers are on, and a hint
 * button, each group on its own rows. Closed: the answer buttons, disabled, with how many picked each and the right
 * one in green.
 *
 * @param quiz - The quiz state.
 * @param question - The question.
 * @param phase - Whether the question is open, paused or closed.
 * @returns The action rows.
 */
export function buildQuestionButtons(
  quiz: QuizState,
  question: Question,
  phase: QuestionPhase,
): APIActionRowComponent<APIButtonComponentWithCustomId>[] {
  const id = question.questionId;
  const closed = phase === "closed";
  const disabled = phase !== "open";
  const button = (
    custom_id: string,
    label: string,
    style: APIButtonComponentWithCustomId["style"],
  ): APIButtonComponentWithCustomId => ({
    type: ComponentType.Button,
    custom_id,
    label: fitLabel(label),
    style,
    disabled,
  });
  const groups: APIButtonComponentWithCustomId[][] = [];
  const hint =
    !closed && (question.hint !== undefined || (isButtonQuestion(question) && question.answers.length > 3))
      ? button(`hint_${id}`, `💡 ${t(quiz.locale, "hintButton")}`, ButtonStyle.Secondary)
      : undefined;

  if (isButtonQuestion(question)) {
    const answers = displayedAnswers(quiz, question).slice(0, 6);
    const picks = Map.groupBy(quiz.answers, (answer) => answer.answerId);

    groups.push(
      answers.map((answer, index) =>
        button(
          `answer_${id}_${answer.answerId}`,
          `${letter(index)} · ${answer.answer}${closed ? ` — ${picks.get(answer.answerId)?.length ?? 0}` : ""}`,
          // The answers matter equally, so Discord's guidelines call for Secondary; the right one turns green on close.
          closed && answer.answerId === question.correctAnswerId ? ButtonStyle.Success : ButtonStyle.Secondary,
        ),
      ),
    );
    if (quiz.rules.confidence && !closed) {
      groups.push(
        answers.map((answer, index) => button(`answer_${id}_${answer.answerId}_b`, `🔥 ${letter(index)}`, ButtonStyle.Danger)),
      );
    }
    if (hint) groups.push([hint]);
  } else if (!closed) {
    const typed = [button(`answertext_${id}`, `✏️ ${t(quiz.locale, "answerButton")}`, ButtonStyle.Primary)];
    if (quiz.rules.confidence) {
      typed.push(button(`answertext_${id}_b`, `🔥 ${t(quiz.locale, "wagerButton")}`, ButtonStyle.Danger));
    }
    if (hint) typed.push(hint);
    groups.push(typed);
  }

  // Six answers with wagers and a hint fill the five rows Discord allows.
  return groups
    .flatMap((group) =>
      Array.from({ length: Math.ceil(group.length / ButtonsPerRow) }, (_, row) =>
        group.slice(row * ButtonsPerRow, (row + 1) * ButtonsPerRow),
      ),
    )
    .slice(0, 5)
    .map((components) => ({ type: ComponentType.ActionRow, components }));
}

/**
 * Builds the question message: the question and its answers, a live countdown (Discord's relative timestamp,
 * which ticks on every player's screen without edits), how many have answered, and the buttons.
 *
 * @param quiz - The quiz state.
 * @param question - The question.
 * @param questionNumber - Its 1-based number in the round.
 * @param phase - Whether the question is open, paused or closed.
 * @param imageUrl - A picture to show, if any.
 * @returns The channel message body.
 */
export function buildQuestionMessage(
  quiz: QuizState,
  question: Question,
  questionNumber: number,
  phase: QuestionPhase,
  imageUrl: string | undefined,
): QuestionMessageBody {
  const { locale } = quiz;
  const type = question.type ?? QuestionType.Choice;
  const answers = displayedAnswers(quiz, question);
  const lines = [`**${question.question}**`];
  if (isButtonQuestion(question) || type === QuestionType.Order) {
    lines.push("", ...answers.map((answer, index) => `**${letter(index)}** · ${answer.answer}`));
  }

  const instructions =
    type === QuestionType.Typed
      ? t(locale, "typeAnswer")
      : type === QuestionType.Number
        ? t(locale, "typeNumber")
        : type === QuestionType.Order
          ? t(locale, "typeOrder")
          : t(locale, "pickAnswer");
  const answered = t(locale, "answeredCount", { count: quiz.answers.length });
  const status =
    phase === "closed"
      ? `🔒 ${t(locale, "closed")} · ${answered}`
      : phase === "paused"
        ? `⏸️ ${t(locale, "paused")} · ${answered}`
        : `⏱️ ${t(locale, "endsIn", { time: `<t:${Math.ceil((quiz.questionEndsAt ?? 0) / 1000)}:R>` })} · ${answered}`;
  // The question and answers come first; the instructions and countdown come after them and must always show.
  const footer = ["", `-# ${instructions}`];
  if (quiz.rules.confidence && phase === "open") {
    footer.push(`-# ${t(locale, "wagerExplained")}`);
  }
  footer.push("", status);
  const footerText = footer.join("\n");
  const description = limitText(lines.join("\n"), MaxEmbedDescription - footerText.length - 1) + "\n" + footerText;

  const title = quiz.onlyUserIds
    ? t(locale, "tieBreakTitle")
    : quiz.rounds.length > 1
      ? t(locale, "roundQuestion", { round: quiz.roundIndex + 1, number: questionNumber })
      : `${t(locale, "quizQuestion")} ${questionNumber}`;
  const embed: APIEmbed = {
    title,
    description,
    color: phase === "closed" ? Colour.Closed : Colour.Question,
  };
  if (imageUrl) {
    embed.image = { url: imageUrl };
  }

  return {
    embeds: [embed],
    components: buildQuestionButtons(quiz, question, phase),
    // The post is edited every few seconds; without this, Discord re-parses any @mention in the question on each edit.
    allowed_mentions: { parse: [] },
  };
}

/**
 * Names an answer by the letter players saw and its text.
 *
 * @param quiz - The quiz state.
 * @param question - The question.
 * @param answerId - The answer.
 * @returns For example "B · Paris", or undefined if the question has no such answer.
 */
function lettered(quiz: QuizState, question: Question, answerId: string | undefined): string | undefined {
  const found = displayedAnswers(quiz, question)
    .entries()
    .find(([, answer]) => answer.answerId === answerId);
  return found ? `${letter(found[0])} · ${found[1].answer}` : undefined;
}

/**
 * Describes the right answer in words.
 *
 * @param quiz - The quiz state.
 * @param question - The question.
 * @returns For example "C · Paris", "1969", or "B, D, A, C" for an order question.
 */
export function correctAnswerText(quiz: QuizState, question: Question): string {
  switch (question.type ?? QuestionType.Choice) {
    case QuestionType.Typed:
      return question.acceptedAnswers?.[0] ?? question.answers[0]?.answer ?? "";
    case QuestionType.Number:
      return String(question.numericAnswer ?? "");
    case QuestionType.Order: {
      const shown = displayedAnswers(quiz, question).map((a) => a.answerId);
      return question.answers.map((a) => letter(shown.indexOf(a.answerId))).join(", ");
    }
    case QuestionType.Choice:
    case QuestionType.TrueFalse:
      return lettered(quiz, question, question.correctAnswerId) ?? "";
  }
}

/**
 * Describes what a player answered.
 *
 * @param quiz - The quiz state.
 * @param question - The question.
 * @param answer - The player's answer.
 * @returns For example "B · London", or what they typed.
 */
export function playerAnswerText(quiz: QuizState, question: Question, answer: RecordedAnswer): string {
  if (isButtonQuestion(question)) {
    return lettered(quiz, question, answer.answerId) ?? "?";
  }
  // Only choice questions may leave the type unset, and they were handled above.
  if (question.type === QuestionType.Order) {
    const shown = displayedAnswers(quiz, question).map((a) => a.answerId);
    return parseOrderGuess(answer.text, shown)
      .map((id) => letter(shown.indexOf(id)))
      .join(", ");
  }
  return answer.text ?? "";
}

/**
 * Builds the private message telling a player how they did.
 *
 * @param quiz - The quiz state, with the question scored.
 * @param question - The question.
 * @param answer - The player's answer.
 * @returns The text for their confirmation message.
 */
export function buildRevealText(quiz: QuizState, question: Question, answer: RecordedAnswer): string {
  const earned = quiz.lastPoints[answer.userId] ?? 0;
  // A typed answer can be long; quote enough of it to recognise.
  const theirs = limitText(playerAnswerText(quiz, question, answer), MaxQuotedAnswer);
  if (quiz.correctUsersForQuestion.includes(answer.userId)) {
    return t(quiz.locale, "youRight", { answer: theirs, points: points(quiz.locale, earned) });
  }
  const penalty = earned < 0 ? t(quiz.locale, "wagerLost", { points: points(quiz.locale, -earned) }) : "";
  const text = t(quiz.locale, "youWrong", { answer: theirs, correct: correctAnswerText(quiz, question), penalty });
  return limitText(text, MaxContent);
}

/**
 * Builds the reveal posted after a question: the right answer, how many got it, the explanation, and who was knocked out.
 *
 * @param quiz - The quiz state, with the question scored.
 * @param question - The question.
 * @param questionNumber - Its 1-based number.
 * @param explanationImageUrl - The explanation picture, if any.
 * @returns The channel message body.
 */
export function buildSummaryMessage(
  quiz: QuizState,
  question: Question,
  questionNumber: number,
  explanationImageUrl: string | undefined,
): RESTPostAPIChannelMessageJSONBody {
  const { locale } = quiz;
  const lines = [
    t(locale, "correctCount", { count: quiz.correctUsersForQuestion.length }),
    t(locale, "correctAnswer", { answer: correctAnswerText(quiz, question) }),
  ];
  if (question.explanation) {
    lines.push(t(locale, "explanation", { text: question.explanation }));
  }
  if (quiz.format === QuizFormat.FastestFinger) {
    // Only the quickest correct answer kept its points.
    const fastest = quiz.correctUsersForQuestion.find((id) => (quiz.lastPoints[id] ?? 0) > 0);
    if (fastest) lines.push("", t(locale, "fastestRight", { name: `<@${fastest}>` }));
  }
  if (quiz.lastLostLife && quiz.lastLostLife.length > 0) {
    lines.push("", t(locale, "lostLife", { names: joinNames(locale, quiz.lastLostLife.map((id) => `<@${id}>`)) }));
  }
  if (quiz.lastEliminated && quiz.lastEliminated.length > 0) {
    lines.push("", t(locale, "eliminated", { names: joinNames(locale, quiz.lastEliminated.map((id) => `<@${id}>`)) }));
  }
  if (quiz.tieBreakWinner) {
    lines.push("", t(locale, "winnerOne", { names: `<@${quiz.tieBreakWinner}>` }));
  }

  const embed: APIEmbed = {
    title: t(locale, "summaryTitle", { number: questionNumber }),
    description: limitText(lines.join("\n"), MaxEmbedDescription),
    color: Colour.Results,
  };
  if (explanationImageUrl) {
    embed.image = { url: explanationImageUrl };
  }
  return { embeds: [embed], allowed_mentions: { parse: [] } };
}
