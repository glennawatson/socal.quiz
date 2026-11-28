import type { IComponentHandlerCommand } from "./discordCommand.interfaces.ts";
import { SlashCommandBuilder, type SlashCommandOptionsOnlyBuilder } from "@discordjs/builders";
import {
  type APIActionRowComponent,
  type APIAllowedMentions,
  type APIButtonComponentWithCustomId,
  type APIChatInputApplicationCommandInteraction,
  type APIEmbed,
  type APIInteractionResponse,
  type APIMessageComponentInteraction,
  ButtonStyle,
  ComponentType,
  InteractionResponseType,
  MessageFlags,
} from "discord-api-types/v10";
import {
  createEphemeralResponse,
  generateErrorResponse,
  generateOptionMissingErrorResponse,
  getOptionValue,
} from "../../util/interactionHelpers.ts";
import type { IQuestionStorage } from "../../util/IQuestionStorage.interfaces.ts";
import { type Question, QuestionType } from "../../question.interfaces.ts";
import { letter, limitText, MaxEmbedDescription } from "../quizMessages.ts";

/** How many questions one practice run asks. */
export const PracticeLength = 5;

/** The footer that carries the bank name between button presses, since custom IDs are limited to 100 characters. */
const FooterPrefix = "Practice · ";

/**
 * Whether a question can be practised with buttons.
 *
 * @param question - The question.
 * @returns True for choice and true/false questions with a right answer.
 */
export function isPracticeQuestion(question: Question): boolean {
  const type = question.type ?? QuestionType.Choice;
  return (
    (type === QuestionType.Choice || type === QuestionType.TrueFalse) &&
    question.question.trim() !== "" &&
    question.answers.some((a) => a.answerId === question.correctAnswerId)
  );
}

/**
 * Builds a practice question card. Each button's custom ID carries the question, the answer, the score so far and
 * how many have been asked, so practice needs no stored state.
 *
 * @param bankName - The bank being practised.
 * @param question - The question to ask.
 * @param score - Right answers so far.
 * @param asked - Questions asked before this one.
 * @param feedback - What happened on the last question, if anything.
 * @returns The message data.
 */
export function buildPracticeCard(
  bankName: string,
  question: Question,
  score: number,
  asked: number,
  feedback: string | undefined,
): {
  embeds: APIEmbed[];
  components: APIActionRowComponent<APIButtonComponentWithCustomId>[];
  allowed_mentions: APIAllowedMentions;
} {
  const answers = question.answers.slice(0, 5);
  const embed: APIEmbed = {
    title: `🎯 Practice question ${asked + 1} of ${PracticeLength}`,
    description: limitText(
      [...(feedback ? [feedback, ""] : []), `**${question.question}**`, "", ...answers.map((a, i) => `**${letter(i)}** · ${a.answer}`)].join(
        "\n",
      ),
      MaxEmbedDescription,
    ),
    color: 0x6d4aff,
    footer: { text: `${FooterPrefix}${bankName} · ${score}/${asked} right` },
  };
  const row: APIActionRowComponent<APIButtonComponentWithCustomId> = {
    type: ComponentType.ActionRow,
    components: answers.map((a, i) => ({
      type: ComponentType.Button,
      custom_id: `practice_${question.questionId}_${a.answerId}_${score}_${asked}`,
      label: `${letter(i)} · ${a.answer}`.slice(0, 80),
      // Equal choices use Secondary, per Discord's button guidelines.
      style: ButtonStyle.Secondary,
    })),
  };
  return { embeds: [embed], components: [row], allowed_mentions: { parse: [] } };
}

/**
 * Reads the bank name back from a practice card's footer.
 *
 * @param footer - The footer text.
 * @returns The bank name, or undefined.
 */
export function bankFromFooter(footer: string | undefined): string | undefined {
  if (!footer?.startsWith(FooterPrefix)) return undefined;
  const rest = footer.slice(FooterPrefix.length);
  const cut = rest.lastIndexOf(" · ");
  return cut >= 0 ? rest.slice(0, cut) : rest;
}

/**
 * Picks a random practice question.
 *
 * @param questions - The candidates.
 * @param random - Returns a number in [0, 1).
 * @returns A question, or undefined if there are none.
 */
export function pickPracticeQuestion(questions: readonly Question[], random: () => number = Math.random): Question | undefined {
  return questions[Math.floor(random() * questions.length)];
}

/** Handles /practice: a private run of five questions from a bank that does not count towards any score. */
export class PracticeCommand implements IComponentHandlerCommand {
  private readonly questionStorage: IQuestionStorage;

  /**
   * @param questionStorage - Where question banks are stored.
   */
  constructor(questionStorage: IQuestionStorage) {
    this.questionStorage = questionStorage;
  }

  public readonly name = "practice";

  /**
   * Returns the slash command definition.
   *
   * @returns The slash command builder.
   */
  public data(): SlashCommandOptionsOnlyBuilder {
    return new SlashCommandBuilder()
      .setName(this.name)
      .setDescription("Practise privately with five questions from a bank")
      .addStringOption((option) =>
        option.setName("bankname").setDescription("The question bank").setRequired(true).setAutocomplete(true),
      );
  }

  /**
   * Loads a bank's practice questions.
   *
   * @param guildId - The guild.
   * @param bankName - The bank.
   * @returns The questions that can be practised.
   */
  private async practiceQuestions(guildId: string, bankName: string): Promise<Question[]> {
    const bank = await this.questionStorage.getQuestionBank(guildId, bankName);
    return bank.questions.filter(isPracticeQuestion);
  }

  /**
   * Starts a practice run.
   *
   * @param interaction - The incoming chat command interaction.
   * @returns The first practice question, privately.
   */
  public async execute(interaction: APIChatInputApplicationCommandInteraction): Promise<APIInteractionResponse> {
    try {
      const guildId = interaction.guild_id;
      const bankName = getOptionValue(interaction.data.options, "bankname");
      if (!guildId || !bankName) return generateOptionMissingErrorResponse("bankname");

      const question = pickPracticeQuestion(await this.practiceQuestions(guildId, bankName));
      if (!question) {
        return createEphemeralResponse(`${bankName} has no multiple-choice questions to practise.`);
      }
      return {
        type: InteractionResponseType.ChannelMessageWithSource,
        data: { ...buildPracticeCard(bankName, question, 0, 0, undefined), flags: MessageFlags.Ephemeral },
      };
    } catch (error) {
      return generateErrorResponse(error as Error);
    }
  }

  /**
   * Marks a practice answer and shows the next question, or the final score after five.
   *
   * @param interaction - The button press.
   * @returns An update to the practice message.
   */
  public async handleComponent(interaction: APIMessageComponentInteraction): Promise<APIInteractionResponse> {
    try {
      const [, questionId, answerId, scoreText, askedText] = interaction.data.custom_id.split("_");
      const guildId = interaction.guild_id;
      const bankName = bankFromFooter(interaction.message.embeds[0]?.footer?.text);
      if (!guildId || !bankName || !questionId) {
        return createEphemeralResponse("This practice run has expired. Start a new one with /practice.");
      }

      const questions = await this.practiceQuestions(guildId, bankName);
      const question = questions.find((q) => q.questionId === questionId);
      if (!question) {
        return createEphemeralResponse("That question has been removed. Start a new run with /practice.");
      }

      const right = answerId === question.correctAnswerId;
      const score = Number(scoreText ?? 0) + (right ? 1 : 0);
      const asked = Number(askedText ?? 0) + 1;
      // Practice questions always have their right answer among the answers.
      const correct = question.answers
        .filter((a) => a.answerId === question.correctAnswerId)
        .map((a) => a.answer)
        .join("");
      const explanation = question.explanation ? `\n-# ${question.explanation}` : "";
      const feedback = `${right ? "✅ Right!" : `❌ The answer was **${correct}**.`}${explanation}`;

      if (asked >= PracticeLength) {
        return {
          type: InteractionResponseType.UpdateMessage,
          data: {
            embeds: [
              {
                title: "🎯 Practice complete",
                description: `${limitText(feedback, MaxEmbedDescription - 120)}\n\nYou got **${score} of ${asked}** right.${score === asked ? " Perfect! 🎉" : ""}\nPractice again with /practice.`,
                color: 0x57f287,
              },
            ],
            components: [],
            allowed_mentions: { parse: [] },
          },
        };
      }

      // Avoid asking the same question twice in a row, unless it is the bank's only one.
      const next = pickPracticeQuestion(questions.filter((q) => q.questionId !== questionId)) ?? question;
      return { type: InteractionResponseType.UpdateMessage, data: buildPracticeCard(bankName, next, score, asked, feedback) };
    } catch (error) {
      return generateErrorResponse(error as Error);
    }
  }
}
