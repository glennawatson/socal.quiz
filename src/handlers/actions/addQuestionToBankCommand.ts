import type { IModalHandlerCommand } from "./discordCommand.interfaces.ts";
import {
  type APIChatInputApplicationCommandInteraction,
  type APIInteractionResponse,
  type APIModalSubmitInteraction,
  InteractionResponseType,
  TextInputStyle,
} from "discord-api-types/v10";
import {
  ModalBuilder,
  SlashCommandBuilder,
  type SlashCommandOptionsOnlyBuilder,
} from "@discordjs/builders";
import { RestError } from "@azure/data-tables";
import {
  createEphemeralResponse,
  generateErrorResponse,
  getComponentValue,
} from "../../util/interactionHelpers.ts";
import {
  createImageUpload,
  createLabeledTextInput,
  getUploadedFileUrl,
} from "../../util/commandHelpers.ts";
import type { IQuestionStorage } from "../../util/IQuestionStorage.interfaces.ts";
import type { Answer } from "../../answer.interfaces.ts";
import type { QuestionBank } from "../../questionBank.interfaces.ts";
import { questionBankProblem, withBankRetry } from "../../util/questionStorage.ts";
import type { GuildQuizConfigStorage } from "../../util/guildQuizConfigStorage.ts";
import { defaultQuizConfig } from "../../quizConfig.interfaces.ts";

/** Handles the /add_question_to_bank slash command and its modal submission to add a new question to a bank. */
export class AddQuestionToBankCommand implements IModalHandlerCommand {
  public static readonly componentIds = {
    bankName: "bankname",
    questionText: "questionText",
    answers: "answers",
    correctAnswerIndex: "correctAnswerIndex",
    /** The image upload field. */
    image: "image",
    /** A pasted image URL, from modals sent before the upload field existed. */
    imageUrl: "imageUrl",
  };

  private readonly questionStorage: IQuestionStorage;
  private readonly configStorage: Pick<GuildQuizConfigStorage, "getEffectiveConfig"> | undefined;

  /**
   * @param questionStorage - The storage interface for managing questions.
   * @param configStorage - The quiz settings, for the time a new question gets.
   */
  constructor(questionStorage: IQuestionStorage, configStorage?: Pick<GuildQuizConfigStorage, "getEffectiveConfig">) {
    this.questionStorage = questionStorage;
    this.configStorage = configStorage;
  }

  /**
   * Returns the slash command definition for adding a question to a bank.
   *
   * @returns The slash command builder.
   */
  public data(): SlashCommandOptionsOnlyBuilder {
    return new SlashCommandBuilder()
      .setName(this.name)
      .setDescription("Add a question to a question bank");
  }

  public name = "add_question_to_bank";

  /**
   * Opens a modal dialog for the user to enter question details.
   *
   * @param interaction - The incoming chat command interaction.
   * @returns A promise that resolves to a modal interaction response.
   */
  public execute(
    interaction: APIChatInputApplicationCommandInteraction,
  ): Promise<APIInteractionResponse> {
    const guildId: string | undefined = interaction.guild_id;

    if (!guildId) {
      return Promise.resolve(createEphemeralResponse("Must have a valid guild id."));
    }

    const modal = new ModalBuilder()
      .setCustomId(this.name)
      .setTitle("Add Question to Bank")
      .addLabelComponents(
        createLabeledTextInput(
          AddQuestionToBankCommand.componentIds.bankName,
          "Question bank",
          TextInputStyle.Short,
          { description: "A new name starts a new bank." },
        ),
        createLabeledTextInput(
          AddQuestionToBankCommand.componentIds.questionText,
          "Question",
          TextInputStyle.Paragraph,
        ),
        createLabeledTextInput(
          AddQuestionToBankCommand.componentIds.answers,
          "Answers",
          TextInputStyle.Paragraph,
          { description: "One answer per line, or separated by commas. Up to 6." },
        ),
        createLabeledTextInput(
          AddQuestionToBankCommand.componentIds.correctAnswerIndex,
          "Correct answer number",
          TextInputStyle.Short,
          { description: "Which answer is right, counting from 1." },
        ),
        createImageUpload(
          AddQuestionToBankCommand.componentIds.image,
          "Picture",
          "Optional image shown with the question.",
        ),
      );

    // Opening a modal needs no I/O; the promise only satisfies the command interface.
    return Promise.resolve({
      type: InteractionResponseType.Modal,
      data: modal.toJSON(),
    });
  }

  /**
   * Processes the submitted modal data, validates inputs, and persists the new question to storage.
   *
   * @param interaction - The modal submit interaction.
   * @returns A promise that resolves to an ephemeral interaction response.
   */
  public async handleModalSubmit(
    interaction: APIModalSubmitInteraction,
  ): Promise<APIInteractionResponse> {
    const guildId: string | undefined = interaction.guild_id;

    if (!guildId) {
      return createEphemeralResponse("Must have a valid guild id.");
    }

    const components = interaction.data.components;

    // Extract values using the componentIds map
    const bankName = getComponentValue(
      components,
      AddQuestionToBankCommand.componentIds.bankName,
    );

    if (!bankName) {
      return createEphemeralResponse("Must specify a valid bank name");
    }
    // A name that cannot be stored would only fail after the picture was downloaded.
    const nameProblem = questionBankProblem({ name: bankName, questions: [] });
    if (nameProblem) {
      return createEphemeralResponse(nameProblem);
    }

    const questionText = getComponentValue(
      components,
      AddQuestionToBankCommand.componentIds.questionText,
    );

    if (!questionText) {
      return createEphemeralResponse(
        `There is no valid question text for ${bankName}`,
      );
    }

    const imageUrl =
      getUploadedFileUrl(interaction.data, AddQuestionToBankCommand.componentIds.image) ??
      getComponentValue(components, AddQuestionToBankCommand.componentIds.imageUrl);

    const answersRaw = getComponentValue(
      components,
      AddQuestionToBankCommand.componentIds.answers,
    );

    if (!answersRaw) {
      return createEphemeralResponse("Must specify at least one answer.");
    }

    // One answer per line, or comma-separated on one line.
    const answerTexts = answersRaw
      .split(answersRaw.includes("\n") ? "\n" : ",")
      .map((a) => a.trim())
      .filter((a) => a.length > 0);

    if (answerTexts.length === 0) {
      return createEphemeralResponse("Must specify at least one answer.");
    }

    const answers: Answer[] = await Promise.all(
      answerTexts.map((text) => this.questionStorage.generateAnswer(text)),
    );

    const correctAnswerIndexStr = getComponentValue(
      components,
      AddQuestionToBankCommand.componentIds.correctAnswerIndex,
    );

    if (!correctAnswerIndexStr) {
      return createEphemeralResponse(
        "Invalid correct answer index. No answer is specified.",
      );
    }

    const correctAnswerIndex = parseInt(correctAnswerIndexStr, 10) - 1;
    if (
      isNaN(correctAnswerIndex) ||
      correctAnswerIndex < 0 ||
      correctAnswerIndex >= answers.length
    ) {
      return createEphemeralResponse(
        `Invalid correct answer index. Please enter a number between 1 and ${answers.length}`,
      );
    }

    const correctAnswer = answers[correctAnswerIndex];

    if (!correctAnswer) {
      return createEphemeralResponse(
        `Invalid correct answer index. Could not find a valid answer.`,
      );
    }

    try {
      // New questions take the server's default time; each question can change its own on the website.
      const timeMs = (await this.configStorage?.getEffectiveConfig(guildId, bankName))?.defaultQuestionShowTimeMs;
      const newQuestion = await this.questionStorage.generateQuestion(
        guildId,
        questionText,
        answers,
        correctAnswer.answerId,
        timeMs ?? defaultQuizConfig.defaultQuestionShowTimeMs,
        imageUrl);

      await withBankRetry(async () => {
        const questionBank = await this.getOrCreateBank(guildId, bankName);
        questionBank.questions = [...questionBank.questions, newQuestion];
        await this.questionStorage.upsertQuestionBank(questionBank);
      });

      return createEphemeralResponse(`Added question to bank ${bankName}.`);
    } catch (error) {
      if (error instanceof Error) {
        return generateErrorResponse(error);
      } else {
        return createEphemeralResponse(
          `Failed to add question to bank ${bankName}: An unknown error occurred.`,
        );
      }
    }
  }

  /**
   * Loads a bank, or starts an empty one if the name is new.
   *
   * @param guildId - The guild.
   * @param bankName - The bank name.
   * @returns The existing bank, or a new empty one.
   */
  private async getOrCreateBank(guildId: string, bankName: string): Promise<QuestionBank> {
    try {
      return await this.questionStorage.getQuestionBank(guildId, bankName);
    } catch (error) {
      if (error instanceof RestError && error.statusCode === 404) {
        return { guildId, name: bankName, questions: [] };
      }
      throw error;
    }
  }
}
