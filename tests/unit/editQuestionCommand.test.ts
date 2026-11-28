import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApplicationCommandOptionType,
  ComponentType,
  InteractionResponseType,
  InteractionType,
} from "discord-api-types/v10";
import { bankHash, EditQuestionCommand } from "../../src/handlers/actions/editQuestionCommand.ts";
import { RestError } from "@azure/data-tables";
import type { IQuestionStorage } from "../../src/util/IQuestionStorage.interfaces.ts";
import type { Question } from "../../src/question.interfaces.ts";
import { createEphemeralResponse, generateOptionMissingErrorResponse } from "../../src/util/interactionHelpers.ts";

const questionId = "11111111-2222-3333-4444-555555555555";

function createQuestion(): Question {
  return {
    questionId,
    question: "What is 2+2?",
    answers: [
      { answerId: "a1", answer: "3" },
      { answerId: "a2", answer: "4" },
    ],
    correctAnswerId: "a2",
    questionShowTimeMs: 15000,
    explanation: "Arithmetic.",
  };
}

const slash = (options: unknown[], guildId: string | null = "guild") =>
  ({
    type: InteractionType.ApplicationCommand,
    guild_id: guildId ?? undefined,
    channel: { id: "channel" },
    data: { name: "edit_question", options },
  }) as never;

const bankOption = { name: "bankname", type: ApplicationCommandOptionType.String, value: "my_bank" };
const questionOption = (value: number) => ({ name: "question", type: ApplicationCommandOptionType.Integer, value });

/** Builds a modal submission with Label components, as current Discord clients send. */
function submission(
  fields: Record<string, string>,
  options: { customId?: string; uploadedUrl?: string; guildId?: string | null } = {},
) {
  const components: unknown[] = Object.entries(fields).map(([custom_id, value]) => ({
    type: ComponentType.Label,
    component: { type: ComponentType.TextInput, custom_id, value },
  }));
  components.push({
    type: ComponentType.Label,
    component: { type: ComponentType.FileUpload, custom_id: "image", values: options.uploadedUrl ? ["att1"] : [] },
  });

  return {
    type: InteractionType.ModalSubmit,
    guild_id: options.guildId === null ? undefined : (options.guildId ?? "guild"),
    data: {
      custom_id: options.customId ?? `edit_question_${questionId}_my_bank`,
      components,
      resolved: options.uploadedUrl ? { attachments: { att1: { id: "att1", url: options.uploadedUrl } } } : undefined,
    },
  } as never;
}

const validFields = {
  questionText: " What is 3+3? ",
  answers: "5\n6\n\n7",
  correctAnswerNumber: "2",
  explanation: "",
};

describe("EditQuestionCommand", () => {
  let storage: {
    getQuestionBank: ReturnType<typeof vi.fn>;
    getQuestionBankNames: ReturnType<typeof vi.fn>;
    upsertQuestionBank: ReturnType<typeof vi.fn>;
    generateAnswer: ReturnType<typeof vi.fn>;
    storeQuestionImage: ReturnType<typeof vi.fn>;
  };
  let command: EditQuestionCommand;

  beforeEach(() => {
    storage = {
      getQuestionBank: vi.fn(async () => ({ guildId: "guild", name: "my_bank", questions: [createQuestion()] })),
      getQuestionBankNames: vi.fn().mockResolvedValue(["my_bank", "History", "Science"]),
      upsertQuestionBank: vi.fn().mockResolvedValue(undefined),
      generateAnswer: vi.fn(async (text: string) => ({ answerId: `new-${text}`, answer: text })),
      storeQuestionImage: vi.fn().mockResolvedValue(undefined),
    };
    command = new EditQuestionCommand(storage as unknown as IQuestionStorage);
  });

  describe("data", () => {
    it("takes a bank and a question number, both with autocomplete", () => {
      const json = command.data().toJSON();
      expect(json.name).toBe("edit_question");
      expect(json.options?.map((o) => [o.name, o.type, "autocomplete" in o && o.autocomplete])).toEqual([
        ["bankname", ApplicationCommandOptionType.String, true],
        ["question", ApplicationCommandOptionType.Integer, true],
      ]);
    });
  });

  describe("execute", () => {
    it("opens a five-field modal pre-filled with the question", async () => {
      const response = (await command.execute(slash([bankOption, questionOption(1)]))) as any;

      expect(response.type).toBe(InteractionResponseType.Modal);
      expect(response.data.custom_id).toBe(`edit_question_${questionId}_my_bank`);
      const labels = response.data.components;
      expect(labels).toHaveLength(5);
      expect(labels.every((c: any) => c.type === ComponentType.Label)).toBe(true);
      const values = Object.fromEntries(
        labels.filter((l: any) => l.component.type === ComponentType.TextInput).map((l: any) => [l.component.custom_id, l.component.value]),
      );
      expect(values).toEqual({
        questionText: "What is 2+2?",
        answers: "3\n4",
        correctAnswerNumber: "2",
        explanation: "Arithmetic.",
      });
      expect(labels[4].component.type).toBe(ComponentType.FileUpload);
    });

    it("says when the bank has no question with that number", async () => {
      expect(await command.execute(slash([bankOption, questionOption(4)]))).toEqual(
        createEphemeralResponse("Bank my_bank has no question 4; it has 1."),
      );
    });

    it("needs a guild, a bank and a question number", async () => {
      expect(await command.execute(slash([bankOption, questionOption(1)], null))).toEqual(
        createEphemeralResponse("Must have a valid guild id."),
      );
      expect(await command.execute(slash([questionOption(1)]))).toEqual(generateOptionMissingErrorResponse("bankname"));
      expect(await command.execute(slash([bankOption]))).toEqual(generateOptionMissingErrorResponse("question"));
    });
  });

  describe("handleAutocomplete", () => {
    const autocomplete = (options: unknown[], guildId: string | undefined = "guild") =>
      ({ guild_id: guildId, data: { name: "edit_question", options } }) as never;

    it("suggests matching bank names", async () => {
      const result = await command.handleAutocomplete(
        autocomplete([{ name: "bankname", type: 3, value: "sci", focused: true }]),
      );
      expect(result).toEqual({ choices: [{ name: "Science", value: "Science" }] });
    });

    it("suggests the bank's questions by number", async () => {
      const result = await command.handleAutocomplete(
        autocomplete([bankOption, { name: "question", type: 4, value: "2+2", focused: true }]),
      );
      expect(result).toEqual({ choices: [{ name: "1. What is 2+2?", value: 1 }] });
    });

    it("suggests nothing without a guild, a focused option, or a bank", async () => {
      expect(await command.handleAutocomplete(autocomplete([], undefined))).toEqual({ choices: [] });
      expect(await command.handleAutocomplete(autocomplete([bankOption]))).toEqual({ choices: [] });
      expect(
        await command.handleAutocomplete(autocomplete([{ name: "question", type: 4, value: "", focused: true }])),
      ).toEqual({ choices: [] });
    });
  });

  describe("handleModalSubmit", () => {
    it("saves the edit, keeping answer IDs by position and adding new answers", async () => {
      const response = await command.handleModalSubmit(submission(validFields));

      expect(response).toEqual(createEphemeralResponse("Updated question 1 in bank my_bank."));
      const saved = storage.upsertQuestionBank.mock.calls[0]![0];
      expect(saved.questions[0]).toEqual({
        ...createQuestion(),
        question: "What is 3+3?",
        answers: [
          { answerId: "a1", answer: "5" },
          { answerId: "a2", answer: "6" },
          { answerId: "new-7", answer: "7" },
        ],
        correctAnswerId: "a2",
        explanation: undefined,
      });
      expect(storage.storeQuestionImage).not.toHaveBeenCalled();
    });

    it("stores an uploaded picture and marks the question as having one", async () => {
      await command.handleModalSubmit(submission(validFields, { uploadedUrl: "https://cdn.discordapp.com/a.png" }));

      expect(storage.storeQuestionImage).toHaveBeenCalledWith("https://cdn.discordapp.com/a.png", "guild", questionId, "QuestionImage");
      expect(storage.upsertQuestionBank.mock.calls[0]![0].questions[0].imagePartitionKey).toBe(`${questionId}-question`);
    });

    it("keeps underscores in the bank name", async () => {
      await command.handleModalSubmit(submission(validFields));
      expect(storage.getQuestionBank).toHaveBeenCalledWith("guild", "my_bank");
    });

    it("rejects missing or invalid fields", async () => {
      expect(await command.handleModalSubmit(submission({ ...validFields, questionText: " " }))).toEqual(
        createEphemeralResponse("The question text is missing."),
      );
      expect(await command.handleModalSubmit(submission({ ...validFields, answers: "only one" }))).toEqual(
        createEphemeralResponse("Give between 2 and 6 answers, one per line."),
      );
      expect(await command.handleModalSubmit(submission({ ...validFields, correctAnswerNumber: "9" }))).toEqual(
        createEphemeralResponse("The correct answer number must be between 1 and 3."),
      );
      expect(storage.upsertQuestionBank).not.toHaveBeenCalled();
    });

    it("needs a guild and a form that names its question", async () => {
      expect(await command.handleModalSubmit(submission(validFields, { guildId: null }))).toEqual(
        createEphemeralResponse("Must have a valid guild id."),
      );
      expect(await command.handleModalSubmit(submission(validFields, { customId: "edit_question_" }))).toEqual(
        createEphemeralResponse("This edit form is missing its question. Run /edit_question again."),
      );
    });

    it("says when the question was deleted in the meantime", async () => {
      storage.getQuestionBank.mockResolvedValue({ guildId: "guild", name: "my_bank", questions: [] });
      expect(await command.handleModalSubmit(submission(validFields))).toEqual(
        createEphemeralResponse("That question is no longer in bank my_bank."),
      );
    });

    it("reports storage errors", async () => {
      storage.upsertQuestionBank.mockRejectedValue(new Error("down"));
      const response = (await command.handleModalSubmit(submission(validFields))) as any;
      expect(response.data.content).toContain("down");
    });

    it("finds a bank whose name was too long for the form's ID by its hash", async () => {
      const longName = "A very long bank name that goes on and on past what fits in an ID";
      storage.getQuestionBankNames.mockResolvedValue(["other", longName]);
      storage.getQuestionBank.mockResolvedValue({ guildId: "guild", name: longName, questions: [createQuestion()] });

      const response = await command.handleModalSubmit(
        submission(validFields, { customId: `edit_question_${questionId}_#${bankHash(longName)}` }),
      );

      expect(storage.getQuestionBank).toHaveBeenCalledWith("guild", longName);
      expect(response).toEqual(createEphemeralResponse(`Updated question 1 in bank ${longName}.`));
    });

    it("says when the hashed bank no longer exists", async () => {
      storage.getQuestionBankNames.mockResolvedValue(["other"]);
      expect(await command.handleModalSubmit(submission(validFields, { customId: `edit_question_${questionId}_#abc` }))).toEqual(
        createEphemeralResponse("That question's bank no longer exists."),
      );
    });

    it("saves again from a fresh read when someone else saved the bank first", async () => {
      storage.upsertQuestionBank.mockRejectedValueOnce(new RestError("changed", { statusCode: 412 })).mockResolvedValue(undefined);
      await command.handleModalSubmit(submission(validFields));
      expect(storage.getQuestionBank).toHaveBeenCalledTimes(2);
      expect(storage.upsertQuestionBank).toHaveBeenCalledTimes(2);
    });

    it("keeps an explanation that was written, and asks for answers when the field is missing", async () => {
      await command.handleModalSubmit(submission({ ...validFields, explanation: " Six. " }));
      expect(storage.upsertQuestionBank.mock.calls[0]![0].questions[0].explanation).toBe("Six.");

      const { answers: _answers, ...withoutAnswers } = validFields;
      expect(await command.handleModalSubmit(submission(withoutAnswers))).toEqual(
        createEphemeralResponse("Give between 2 and 6 answers, one per line."),
      );
    });
  });

  describe("execute edges", () => {
    it("leaves the correct number blank when the question has lost its right answer, and notes a current picture", async () => {
      storage.getQuestionBank.mockResolvedValue({
        guildId: "guild",
        name: "my_bank",
        questions: [{ ...createQuestion(), correctAnswerId: "gone", imagePartitionKey: "p" }],
      });
      const response = (await command.execute(slash([bankOption, questionOption(1)]))) as any;
      const labels = response.data.components;
      // An empty value is left out of the input, so the field shows blank.
      expect(labels[2].component.value).toBeUndefined();
      expect(labels[4].description).toBe("Leave empty to keep the current picture.");
    });

    it("reports storage errors", async () => {
      storage.getQuestionBank.mockRejectedValue(new Error("down"));
      const response = (await command.execute(slash([bankOption, questionOption(1)]))) as any;
      expect(response.data.content).toContain("down");
    });

    it("puts a bank name too long for the form's ID in as a short hash", async () => {
      const longName = "A very long bank name that goes on and on past what fits in an ID";
      storage.getQuestionBank.mockResolvedValue({ guildId: "guild", name: longName, questions: [createQuestion()] });
      const response = (await command.execute(slash([{ ...bankOption, value: longName }, questionOption(1)]))) as any;
      expect(response.data.custom_id).toBe(`edit_question_${questionId}_#${bankHash(longName)}`);
      expect(response.data.custom_id.length).toBeLessThanOrEqual(100);
    });
  });
});
