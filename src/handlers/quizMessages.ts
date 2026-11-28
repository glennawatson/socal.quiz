import {
  type APIComponentInContainer,
  type APIContainerComponent,
  ComponentType,
  MessageFlags,
  type RESTPostAPIChannelMessageJSONBody,
  SeparatorSpacingSize,
} from "discord-api-types/v10";
import type { QuizRound, Scoreboard } from "./quizState.interfaces.js";
import { formatPoints, rankScores, topThree } from "./scoreboard.js";

/** Accent colours for the quiz's Components V2 containers. */
const Colour = {
  Round: 0x5865f2,
  Results: 0x57f287,
  Winner: 0xfee75c,
} as const;

const Medals = ["🥇", "🥈", "🥉"] as const;

/** Discord allows at most 4000 characters across a message's text displays. */
const MaxLeaderboardLines = 25;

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
  const container: APIContainerComponent = {
    type: ComponentType.Container,
    accent_color: accentColour,
    components,
  };

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
    allowed_mentions: { users: mentionedUserIds },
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
 * @param scores - The scoreboard to show.
 * @returns The leaderboard lines, or a note that nobody scored.
 */
export function formatLeaderboard(scores: Scoreboard): string {
  const ranked = rankScores(scores);
  if (ranked.length === 0) {
    return "Nobody answered this time.";
  }

  const lines = ranked
    .slice(0, MaxLeaderboardLines)
    .map((entry) => `**${entry.rank}.** <@${entry.userId}> — ${formatPoints(entry.score)}`);
  const hidden = ranked.length - MaxLeaderboardLines;
  return hidden > 0 ? `${lines.join("\n")}\n…and ${hidden} more` : lines.join("\n");
}

/**
 * Builds the message posted when a round starts.
 *
 * @param round - The round starting.
 * @param roundNumber - The 1-based round number.
 * @param roundCount - How many rounds the game has.
 * @param defaultQuestionTimeMs - The question time used when the round does not set one.
 * @returns The channel message body.
 */
export function buildRoundStartMessage(
  round: QuizRound,
  roundNumber: number,
  roundCount: number,
  defaultQuestionTimeMs: number,
): RESTPostAPIChannelMessageJSONBody {
  const seconds = Math.round((round.questionTimeMs ?? defaultQuestionTimeMs) / 1000);
  const questionCount = round.questions.length;
  return containerMessage(Colour.Round, [
    text(`## Round ${roundNumber} of ${roundCount}: ${round.name}`),
    text(
      `${questionCount} ${questionCount === 1 ? "question" : "questions"}, ${seconds} seconds each. Get ready!`,
    ),
  ]);
}

/**
 * Builds the message posted at the end of a round, with the round's scores and the game totals.
 *
 * @param round - The round that finished.
 * @param roundNumber - The 1-based round number.
 * @param roundScores - Points scored in this round.
 * @param totalScores - Points across the game so far, including this round.
 * @returns The channel message body.
 */
export function buildRoundResultsMessage(
  round: QuizRound,
  roundNumber: number,
  roundScores: Scoreboard,
  totalScores: Scoreboard,
): RESTPostAPIChannelMessageJSONBody {
  return containerMessage(Colour.Results, [
    text(`## Round ${roundNumber} results: ${round.name}`),
    text(formatLeaderboard(roundScores)),
    divider(),
    text("### Game totals"),
    text(formatLeaderboard(totalScores)),
  ]);
}

/**
 * Builds the end-of-game message: congratulations, the top three, and the final standings.
 * The top three are pinged; nobody else is.
 *
 * @param totalScores - Points across the whole game.
 * @returns The channel message body.
 */
export function buildFinalResultsMessage(totalScores: Scoreboard): RESTPostAPIChannelMessageJSONBody {
  const podium = topThree(totalScores);
  if (podium.length === 0) {
    return containerMessage(Colour.Winner, [
      text("## The quiz is over!"),
      text("Nobody scored this time. Thanks for playing!"),
    ]);
  }

  const podiumLines = podium.map(
    (entry) => `${Medals[entry.rank - 1] ?? ""} <@${entry.userId}> — ${formatPoints(entry.score)}`,
  );
  const winners = podium.filter((entry) => entry.rank === 1).map((entry) => `<@${entry.userId}>`);

  return containerMessage(
    Colour.Winner,
    [
      text("## 🎉 Congratulations!"),
      text(`${winners.join(" and ")} ${winners.length === 1 ? "wins" : "share first place in"} the quiz!`),
      divider(),
      text(`### Top 3\n${podiumLines.join("\n")}`),
      divider(),
      text(`### Final standings\n${formatLeaderboard(totalScores)}`),
    ],
    podium.map((entry) => entry.userId),
  );
}
