import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEphemeralResponse } from "../../src/util/interactionHelpers.ts";
import InteractionGenerator from "../helpers/InteractionGenerator.ts";
import {
  type APIChatInputApplicationCommandInteraction,
  type APIModalInteractionResponse,
  type APIModalSubmitInteraction,
  ComponentType,
} from "discord-api-types/v10";
import { RestError } from "@azure/data-tables";
import { type IQuestionStorage } from "../../src/util/IQuestionStorage.interfaces.ts";
import { AddQuestionToBankCommand } from "../../src/handlers/actions/addQuestionToBankCommand.ts";
import { type Answer } from "../../src/answer.interfaces.ts";

describe("AddQuestionToBankCommand", () => {
  let questionStorage: IQuestionStorage;
  let addQuestionToBankCommand: AddQuestionToBankCommand;
  let spyGenerateAndAddQuestion = vi.fn();

  beforeEach(() => {
    spyGenerateAndAddQuestion = vi.fn();
    questionStorage = {
      generateAnswer: vi.fn((answerText: string) => {
        return Promise.resolve({
          answerId: answerText + "id",
          answer: answerText,
        } as Answer);
      }),
      generateQuestion: spyGenerateAndAddQuestion,
      getQuestionBank: vi.fn().mockResolvedValue({ name: '', guildId: '', questions: [] }),
      upsertQuestionBank: vi.fn(),
    } as unknown as IQuestionStorage;

    addQuestionToBankCommand = new AddQuestionToBankCommand(questionStorage);
  });

  describe("data", () => {
    it("should return the correct command data", () => {
      const commandData = addQuestionToBankCommand.data();
      expect(commandData.name).toBe("add_question_to_bank");
    });
  });

  describe("execute", () => {
    it("should return a error if guild id is null", async () => {
      const interaction = InteractionGenerator.generateAddQuestionOptions(
          "123",
          "sampleBank",
          "My life is",
          ["1", "2", "3", "4"],
          0,
      );

      delete interaction.guild_id;

      const response = await addQuestionToBankCommand.execute(interaction);

      expect(response).toEqual(
          createEphemeralResponse(
              "Must have a valid guild id.",
          ),
      );
    });

    it("should generate a modal response", async () => {
      const interaction: APIChatInputApplicationCommandInteraction =
        InteractionGenerator.generateAddQuestionOptions(
          "123",
          "sampleBank",
          "My life is",
          ["1", "2", "3", "4"],
          0,
        );

      const response = (await addQuestionToBankCommand.execute(
        interaction,
      )) as APIModalInteractionResponse;

      expect(response.type).toBe(9); // Modal
      expect(response.data.custom_id).toBe("add_question_to_bank");
      expect(response.data.title).toBe("Add Question to Bank");
      // Discord allows five top-level modal components, now laid out as Labels.
      expect(response.data.components).toHaveLength(5);
      expect(response.data.components.every((c) => c.type === ComponentType.Label)).toBe(true);
    });
  });

  describe("handleModalSubmit with the Label layout", () => {
    const labelSubmission = (answers: string, uploadedUrl?: string, bankName = "Brand new") =>
      ({
        guild_id: "123",
        type: 5,
        data: {
          custom_id: "add_question_to_bank",
          components: [
            ["bankname", bankName],
            ["questionText", "Capital of France?"],
            ["answers", answers],
            ["correctAnswerIndex", "2"],
          ]
            .map(([custom_id, value]) => ({
              type: ComponentType.Label,
              component: { type: ComponentType.TextInput, custom_id, value },
            }))
            .concat([
              {
                type: ComponentType.Label,
                component: { type: ComponentType.FileUpload, custom_id: "image", values: uploadedUrl ? ["att"] : [] } as never,
              },
            ]),
          resolved: uploadedUrl ? { attachments: { att: { url: uploadedUrl } } } : undefined,
        },
      }) as unknown as APIModalSubmitInteraction;

    it("reads one answer per line and passes the uploaded picture's URL", async () => {
      await addQuestionToBankCommand.handleModalSubmit(labelSubmission("Berlin\nParis\nRome", "https://cdn/p.png"));

      expect(spyGenerateAndAddQuestion).toHaveBeenCalledWith(
        "123",
        "Capital of France?",
        [
          { answerId: "Berlinid", answer: "Berlin" },
          { answerId: "Parisid", answer: "Paris" },
          { answerId: "Romeid", answer: "Rome" },
        ],
        "Parisid",
        20000,
        "https://cdn/p.png",
      );
    });

    it("starts a new bank when the name does not exist yet", async () => {
      questionStorage.getQuestionBank = vi.fn().mockRejectedValue(new RestError("Not Found", { statusCode: 404 }));
      spyGenerateAndAddQuestion.mockResolvedValue({ questionId: "q" });

      const response = await addQuestionToBankCommand.handleModalSubmit(labelSubmission("Berlin, Paris"));

      expect(questionStorage.upsertQuestionBank).toHaveBeenCalledWith({
        guildId: "123",
        name: "Brand new",
        questions: [{ questionId: "q" }],
      });
      expect(response).toEqual(createEphemeralResponse("Added question to bank Brand new."));
    });

    it("gives a new question the server's default time", async () => {
      const configStorage = { getEffectiveConfig: vi.fn().mockResolvedValue({ defaultQuestionShowTimeMs: 45000 }) };
      const command = new AddQuestionToBankCommand(questionStorage, configStorage as never);

      await command.handleModalSubmit(labelSubmission("Berlin\nParis"));

      expect(configStorage.getEffectiveConfig).toHaveBeenCalledWith("123", "Brand new");
      expect(vi.mocked(questionStorage.generateQuestion).mock.calls.at(-1)![4]).toBe(45000);
    });

    it("refuses a bank name that cannot be stored, before downloading the picture", async () => {
      const response = await addQuestionToBankCommand.handleModalSubmit(labelSubmission("Berlin, Paris", undefined, "Film / TV"));
      expect(JSON.stringify(response)).toContain("cannot contain");
      expect(spyGenerateAndAddQuestion).not.toHaveBeenCalled();
    });

    it("adds the question again from a fresh read when someone else saved the bank first", async () => {
      questionStorage.upsertQuestionBank = vi
        .fn()
        .mockRejectedValueOnce(new RestError("changed", { statusCode: 412 }))
        .mockResolvedValue(undefined);
      questionStorage.getQuestionBank = vi
        .fn()
        .mockResolvedValueOnce({ guildId: "123", name: "Brand new", questions: [], etag: "1" })
        .mockResolvedValueOnce({ guildId: "123", name: "Brand new", questions: [{ questionId: "other" }], etag: "2" });
      spyGenerateAndAddQuestion.mockResolvedValue({ questionId: "q" });

      await addQuestionToBankCommand.handleModalSubmit(labelSubmission("Berlin, Paris"));

      expect(vi.mocked(questionStorage.upsertQuestionBank).mock.calls.at(-1)![0]).toEqual({
        guildId: "123",
        name: "Brand new",
        questions: [{ questionId: "other" }, { questionId: "q" }],
        etag: "2",
      });
    });

    it("passes on other storage errors", async () => {
      questionStorage.getQuestionBank = vi.fn().mockRejectedValue(new RestError("Server Busy", { statusCode: 503 }));

      const response = (await addQuestionToBankCommand.handleModalSubmit(labelSubmission("Berlin, Paris"))) as any;

      expect(response.data.content).toBe("Server Busy");
    });
  });

  describe("handleModalSubmit", () => {
    it("should return a error if guild id is null", async () => {
      const interaction: APIModalSubmitInteraction =
          InteractionGenerator.generateModalSubmit(
              "123",
              "sampleBank",
              "What is 2+2?",
              ["2", "3", "4"],
              2,
          );

      delete interaction.guild_id;

      const response = await addQuestionToBankCommand.handleModalSubmit(interaction);

      expect(response).toEqual(
          createEphemeralResponse(
              "Must have a valid guild id.",
          ),
      );
    });

    it("should add a question to the bank and return a confirmation message", async () => {
      const interaction: APIModalSubmitInteraction =
        InteractionGenerator.generateModalSubmit(
          "123",
          "sampleBank",
          "What is 2+2?",
          ["2", "3", "4"],
          3,
        );

      const response =
        await addQuestionToBankCommand.handleModalSubmit(interaction);

      expect(spyGenerateAndAddQuestion).toHaveBeenCalledWith(
        "123",
        "What is 2+2?",
        [
          { answerId: "2id", answer: "2" },
          { answerId: "3id", answer: "3" },
          { answerId: "4id", answer: "4" },
        ],
        "4id",
        20000,
        "",
      );
      expect(response).toEqual(
        createEphemeralResponse("Added question to bank sampleBank."),
      );
    });

    it("should return an error if the question text is missing", async () => {
      const interaction: APIModalSubmitInteraction =
        InteractionGenerator.generateModalSubmit(
          "123",
          "sampleBank",
          "",
          ["2", "3", "4"],
          2,
        );

      const response =
        await addQuestionToBankCommand.handleModalSubmit(interaction);

      expect(response).toEqual(
        createEphemeralResponse(
          "There is no valid question text for sampleBank",
        ),
      );
    });

    it("should return an error if the correct answer index is missing", async () => {
      const interaction: APIModalSubmitInteraction =
        InteractionGenerator.generateModalSubmit(
          "123",
          "sampleBank",
          "What is 2+2?",
          ["2", "3", "4"],
          undefined,
        );

      const response =
        await addQuestionToBankCommand.handleModalSubmit(interaction);

      expect(response).toEqual(
        createEphemeralResponse(
          "Invalid correct answer index. No answer is specified.",
        ),
      );
    });

    it("should return an error if the correct answer index is not a number", async () => {
      const interaction: APIModalSubmitInteraction =
        InteractionGenerator.generateModalSubmit(
          "123",
          "sampleBank",
          "What is 2+2?",
          ["2", "3", "4"],
          "invalid",
        );

      const response =
        await addQuestionToBankCommand.handleModalSubmit(interaction);

      expect(response).toEqual(
        createEphemeralResponse(
          "Invalid correct answer index. Please enter a number between 1 and 3",
        ),
      );
    });

    it("should return an error if the correct answer index is out of range", async () => {
      const interaction: APIModalSubmitInteraction =
        InteractionGenerator.generateModalSubmit(
          "123",
          "sampleBank",
          "What is 2+2?",
          ["2", "3", "4"],
          5,
        );

      const response =
        await addQuestionToBankCommand.handleModalSubmit(interaction);

      expect(response).toEqual(
        createEphemeralResponse(
          "Invalid correct answer index. Please enter a number between 1 and 3",
        ),
      );
    });

    it("should return an error if the correct answer is not found", async () => {
      const interaction: APIModalSubmitInteraction =
        InteractionGenerator.generateModalSubmit(
          "123",
          "sampleBank",
          "What is 2+2?",
          ["2", "3", "4"],
          3,
        );

      // Simulate generateAnswer returning undefined for the correct answer
      (questionStorage.generateAnswer as any).mockImplementation(
        (answerText: string) => {
          if (answerText === "4") {
            return undefined;
          }
          return Promise.resolve({
            answerId: answerText + "id",
            answer: answerText,
          } as Answer);
        },
      );

      const response =
        await addQuestionToBankCommand.handleModalSubmit(interaction);

      expect(response).toEqual(
        createEphemeralResponse(
          "Invalid correct answer index. Could not find a valid answer.",
        ),
      );
    });

    it("should return an error if answersRaw is undefined", async () => {
      const interaction: APIModalSubmitInteraction =
        InteractionGenerator.generateModalSubmit(
          "123",
          "sampleBank",
          "What is 2+2?",
          [],
          2,
        );

      // Override the answers component to have no value
      const answersComponent = interaction.data.components.find(
        (c: any) => c.components?.[0]?.custom_id === "answers",
      ) as any;
      if (answersComponent) {
        answersComponent.components[0].value = "";
      }

      const response =
        await addQuestionToBankCommand.handleModalSubmit(interaction);

      expect(response).toEqual(
        createEphemeralResponse("Must specify at least one answer."),
      );
    });

    it("should return an error if all answers are empty after splitting", async () => {
      const interaction: APIModalSubmitInteraction =
        InteractionGenerator.generateModalSubmit(
          "123",
          "sampleBank",
          "What is 2+2?",
          [],
          2,
        );

      // Override the answers component to have only commas/whitespace
      const answersComponent = interaction.data.components.find(
        (c: any) => c.components?.[0]?.custom_id === "answers",
      ) as any;
      if (answersComponent) {
        answersComponent.components[0].value = ", , ,";
      }

      const response =
        await addQuestionToBankCommand.handleModalSubmit(interaction);

      expect(response).toEqual(
        createEphemeralResponse("Must specify at least one answer."),
      );
    });

    it("should return a generic error response if an unknown error occurs", async () => {
      questionStorage.generateQuestion = vi
        .fn()
        .mockImplementation(() => {
          throw new Error("Unknown error");
        });

      const interaction: APIModalSubmitInteraction =
        InteractionGenerator.generateModalSubmit(
          "123",
          "sampleBank",
          "What is 2+2?",
          ["2", "3", "4"],
          2,
        );

      const response =
        await addQuestionToBankCommand.handleModalSubmit(interaction);

      expect(response).toEqual(createEphemeralResponse("Unknown error"));
    });

    it("should return an error if the bank name is missing", async () => {
      const interaction: APIModalSubmitInteraction =
        InteractionGenerator.generateModalSubmit(
          "123",
          "",
          "What is 2+2?",
          ["2", "3", "4"],
          2,
        );

      const response =
        await addQuestionToBankCommand.handleModalSubmit(interaction);

      expect(response).toEqual(
        createEphemeralResponse("Must specify a valid bank name"),
      );
    });

    it("should return a generic error response if an unknown error occurs", async () => {
      questionStorage.generateQuestion = vi
        .fn()
        .mockImplementation(() => {
          throw "Unknown error";
        });

      const interaction: APIModalSubmitInteraction =
        InteractionGenerator.generateModalSubmit(
          "123",
          "sampleBank",
          "What is 2+2?",
          ["2", "3", "4"],
          2,
        );

      const response =
        await addQuestionToBankCommand.handleModalSubmit(interaction);

      expect(response).toEqual(
        createEphemeralResponse(
          "Failed to add question to bank sampleBank: An unknown error occurred.",
        ),
      );
    });
  });
});
