import type { IModalHandlerCommand } from "./discordCommand.interfaces.ts";
import { ModalBuilder, SlashCommandBuilder, type SlashCommandOptionsOnlyBuilder } from "@discordjs/builders";
import {
  type APIApplicationCommandAutocompleteInteraction,
  type APIChatInputApplicationCommandInteraction,
  type APICommandAutocompleteInteractionResponseCallbackData,
  type APIInteractionResponse,
  type APIModalSubmitInteraction,
  InteractionResponseType,
  TextInputStyle,
} from "discord-api-types/v10";
import {
  createEphemeralResponse,
  generateErrorResponse,
  generateOptionMissingErrorResponse,
  getComponentValue,
  getIntegerOptionValue,
  getOptionValue,
} from "../../util/interactionHelpers.ts";
import { createImageUpload, createLabeledTextInput, getUploadedFileUrl } from "../../util/commandHelpers.ts";
import type { Question } from "../../question.interfaces.ts";
import type { Answer } from "../../answer.interfaces.ts";
import type { IQuestionStorage } from "../../util/IQuestionStorage.interfaces.ts";
import { ImageType } from "../../util/IQuestionStorage.interfaces.ts";
import { withBankRetry } from "../../util/questionStorage.ts";
import { createHash } from "node:crypto";

/** Discord shows at most this many answer buttons, so a question keeps at most this many answers. */
const MaxAnswers = 6;

/**
 * Handles /edit_question: picks a question by its number in the bank and opens a modal to change it.
 *
 * Discord modals hold at most five fields, so the modal covers the question, answers, correct answer,
 * explanation and picture. The question time and explanation picture are edited in the web editor.
 */
export class EditQuestionCommand implements IModalHandlerCommand {
  public static readonly componentIds = {
    questionText: "questionText",
    answers: "answers",
    correctAnswerNumber: "correctAnswerNumber",
    explanation: "explanation",
    image: "image",
  };

  public static readonly optionIds = {
    bankName: "bankname",
    questionNumber: "question",
  };

  public readonly name = "edit_question";

  private readonly questionStorage: IQuestionStorage;

  /**
   * @param questionStorage - The storage interface for managing questions.
   */
  constructor(questionStorage: IQuestionStorage) {
    this.questionStorage = questionStorage;
  }

  /**
   * Returns the slash command definition: the bank, then the question number within it.
   *
   * @returns The slash command builder.
   */
  public data(): SlashCommandOptionsOnlyBuilder {
    return new SlashCommandBuilder()
      .setName(this.name)
      .setDescription("Edit a question in a question bank")
      .addStringOption((option) =>
        option
          .setName(EditQuestionCommand.optionIds.bankName)
          .setDescription("The question bank")
          .setRequired(true)
          .setAutocomplete(true),
      )
      .addIntegerOption((option) =>
        option
          .setName(EditQuestionCommand.optionIds.questionNumber)
          .setDescription("The question's number in the bank")
          .setRequired(true)
          .setMinValue(1)
          .setAutocomplete(true),
      );
  }

  /**
   * Suggests bank names, or the bank's questions by number and text.
   *
   * @param interaction - The autocomplete interaction.
   * @returns Up to 25 choices.
   */
  public async handleAutocomplete(
    interaction: APIApplicationCommandAutocompleteInteraction,
  ): Promise<APICommandAutocompleteInteractionResponseCallbackData> {
    const guildId = interaction.guild_id;
    const options = interaction.data.options;
    const focused = options.find((option) => "focused" in option && option.focused);
    if (!guildId || !focused || !("value" in focused)) {
      return { choices: [] };
    }

    const query = String(focused.value).toLowerCase();
    if (focused.name === EditQuestionCommand.optionIds.bankName) {
      const bankNames = await this.questionStorage.getQuestionBankNames(guildId);
      const choices = bankNames
        .filter((name) => name.toLowerCase().includes(query))
        .slice(0, 25)
        .map((name) => ({ name, value: name }));
      return { choices };
    }

    const bankName = getOptionValue(options, EditQuestionCommand.optionIds.bankName);
    if (!bankName) {
      return { choices: [] };
    }

    const { questions } = await this.questionStorage.getQuestionBank(guildId, bankName);
    const choices = questions
      .map((question, index) => ({ name: `${index + 1}. ${question.question}`.slice(0, 100), value: index + 1 }))
      .filter((choice) => choice.name.toLowerCase().includes(query))
      .slice(0, 25);
    return { choices };
  }

  /**
   * Finds the question and opens a modal pre-filled with it.
   *
   * @param interaction - The incoming chat command interaction.
   * @returns A promise that resolves to a modal, or an ephemeral error.
   */
  public async execute(interaction: APIChatInputApplicationCommandInteraction): Promise<APIInteractionResponse> {
    try {
      const guildId = interaction.guild_id;
      if (!guildId) {
        return createEphemeralResponse("Must have a valid guild id.");
      }

      const bankName = getOptionValue(interaction.data.options, EditQuestionCommand.optionIds.bankName);
      if (!bankName) {
        return generateOptionMissingErrorResponse(EditQuestionCommand.optionIds.bankName);
      }

      const questionNumber = getIntegerOptionValue(interaction.data.options, EditQuestionCommand.optionIds.questionNumber);
      if (questionNumber === undefined) {
        return generateOptionMissingErrorResponse(EditQuestionCommand.optionIds.questionNumber);
      }

      const { questions } = await this.questionStorage.getQuestionBank(guildId, bankName);
      const question = questions[questionNumber - 1];
      if (!question) {
        return createEphemeralResponse(
          `Bank ${bankName} has no question ${questionNumber}; it has ${questions.length}.`,
        );
      }

      return { type: InteractionResponseType.Modal, data: this.buildModal(bankName, question).toJSON() };
    } catch (error) {
      return generateErrorResponse(error as Error);
    }
  }

  /**
   * Builds the edit modal. Its custom ID carries the question ID and bank name for the submission.
   *
   * @param bankName - The bank the question is in.
   * @param question - The question being edited.
   * @returns The modal.
   */
  private buildModal(bankName: string, question: Question): ModalBuilder {
    const correctNumber = question.answers.findIndex((a) => a.answerId === question.correctAnswerId) + 1;
    // Discord allows 100 characters for the ID; a bank name too long to fit goes in as a short hash instead.
    const full = `${this.name}_${question.questionId}_${bankName}`;
    const customId = full.length <= MaxCustomId ? full : `${this.name}_${question.questionId}_${BankHashMark}${bankHash(bankName)}`;
    return new ModalBuilder()
      .setCustomId(customId)
      .setTitle("Edit Question")
      .addLabelComponents(
        createLabeledTextInput(EditQuestionCommand.componentIds.questionText, "Question", TextInputStyle.Paragraph, {
          value: question.question,
        }),
        createLabeledTextInput(EditQuestionCommand.componentIds.answers, "Answers", TextInputStyle.Paragraph, {
          description: `One answer per line. Up to ${MaxAnswers}.`,
          value: question.answers.map((a) => a.answer).join("\n"),
        }),
        createLabeledTextInput(
          EditQuestionCommand.componentIds.correctAnswerNumber,
          "Correct answer number",
          TextInputStyle.Short,
          { description: "Which line above is right, counting from 1.", value: correctNumber > 0 ? String(correctNumber) : "" },
        ),
        createLabeledTextInput(EditQuestionCommand.componentIds.explanation, "Explanation", TextInputStyle.Paragraph, {
          description: "Shown after the answer is revealed. Optional.",
          value: question.explanation,
          required: false,
        }),
        createImageUpload(
          EditQuestionCommand.componentIds.image,
          "New picture",
          question.imagePartitionKey ? "Leave empty to keep the current picture." : "Optional image shown with the question.",
        ),
      );
  }

  /**
   * Saves the edited question. Answers keep their IDs by position, so a reworded answer stays the same answer.
   *
   * @param interaction - The modal submit interaction.
   * @returns A promise that resolves to an ephemeral interaction response.
   */
  public async handleModalSubmit(interaction: APIModalSubmitInteraction): Promise<APIInteractionResponse> {
    const guildId = interaction.guild_id;
    if (!guildId) {
      return createEphemeralResponse("Must have a valid guild id.");
    }

    // The custom ID is "edit_question_{questionId}_{bankName}". Question IDs are UUIDs without underscores,
    // so the first underscore after the prefix ends the ID and the bank name may contain underscores.
    const suffix = interaction.data.custom_id.slice(this.name.length + 1);
    const separator = suffix.indexOf("_");
    if (separator <= 0) {
      return createEphemeralResponse("This edit form is missing its question. Run /edit_question again.");
    }
    const questionId = suffix.slice(0, separator);
    const bankRef = suffix.slice(separator + 1);

    const components = interaction.data.components;
    const questionText = getComponentValue(components, EditQuestionCommand.componentIds.questionText)?.trim();
    if (!questionText) {
      return createEphemeralResponse("The question text is missing.");
    }

    const answerTexts = (getComponentValue(components, EditQuestionCommand.componentIds.answers) ?? "")
      .split("\n")
      .map((a) => a.trim())
      .filter((a) => a.length > 0);
    if (answerTexts.length < 2 || answerTexts.length > MaxAnswers) {
      return createEphemeralResponse(`Give between 2 and ${MaxAnswers} answers, one per line.`);
    }

    const correctNumber = Number(getComponentValue(components, EditQuestionCommand.componentIds.correctAnswerNumber));
    if (!Number.isInteger(correctNumber) || correctNumber < 1 || correctNumber > answerTexts.length) {
      return createEphemeralResponse(`The correct answer number must be between 1 and ${answerTexts.length}.`);
    }

    try {
      const bankName = bankRef.startsWith(BankHashMark)
        ? (await this.questionStorage.getQuestionBankNames(guildId)).find((name) => bankHash(name) === bankRef.slice(1))
        : bankRef;
      if (bankName === undefined) {
        return createEphemeralResponse("That question's bank no longer exists.");
      }

      const imageUrl = getUploadedFileUrl(interaction.data, EditQuestionCommand.componentIds.image);
      if (imageUrl) {
        await this.questionStorage.storeQuestionImage(imageUrl, guildId, questionId, ImageType.Question);
      }
      const explanation = getComponentValue(components, EditQuestionCommand.componentIds.explanation)?.trim();

      // Read, change and save again if someone else saved the bank in between.
      return await withBankRetry(async () => {
        const bank = await this.questionStorage.getQuestionBank(guildId, bankName);
        const index = bank.questions.findIndex((q) => q.questionId === questionId);
        const existing = bank.questions[index];
        if (!existing) {
          return createEphemeralResponse(`That question is no longer in bank ${bankName}.`);
        }

        const answers: Answer[] = await Promise.all(
          answerTexts.map(async (text, i) => {
            const kept = existing.answers[i];
            return kept ? { ...kept, answer: text } : await this.questionStorage.generateAnswer(text);
          }),
        );
        bank.questions[index] = {
          ...existing,
          question: questionText,
          answers,
          // The number was checked against the answers above.
          correctAnswerId: (answers[correctNumber - 1] as Answer).answerId,
          explanation: explanation === "" ? undefined : explanation,
          imagePartitionKey: imageUrl ? `${questionId}-question` : existing.imagePartitionKey,
        };

        await this.questionStorage.upsertQuestionBank(bank);
        return createEphemeralResponse(`Updated question ${index + 1} in bank ${bankName}.`);
      });
    } catch (error) {
      return generateErrorResponse(error as Error);
    }
  }
}

/** Discord allows custom IDs of up to 100 characters. */
const MaxCustomId = 100;

/** Marks a bank given by its hash in the form's ID; bank names cannot contain it. */
const BankHashMark = "#";

/**
 * Shortens a bank name to a hash that fits in a form's ID.
 *
 * @param bankName - The bank name.
 * @returns The first 16 hex digits of its SHA-256.
 */
export function bankHash(bankName: string): string {
  return createHash("sha256").update(bankName).digest("hex").slice(0, 16);
}
