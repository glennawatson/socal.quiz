import { describe, expect, it, vi } from "vitest";
import { InteractionResponseType, MessageFlags, ApplicationCommandOptionType } from "discord-api-types/v10";
import {
  bankFromFooter,
  buildPracticeCard,
  isPracticeQuestion,
  PracticeCommand,
  PracticeLength,
  pickPracticeQuestion,
} from "../../src/handlers/actions/practiceCommand.ts";
import type { IQuestionStorage } from "../../src/util/IQuestionStorage.interfaces.ts";
import type { Question } from "../../src/question.interfaces.ts";

const q = (id: string, extra: Partial<Question> = {}): Question => ({
  questionId: id,
  question: `${id}?`,
  answers: [
    { answerId: `${id}-r`, answer: "Right" },
    { answerId: `${id}-w`, answer: "Wrong" },
  ],
  correctAnswerId: `${id}-r`,
  questionShowTimeMs: 1000,
  explanation: `Because ${id}`,
  ...extra,
});

const storage = (questions: Question[]) =>
  ({ getQuestionBank: vi.fn().mockResolvedValue({ name: "My Bank", guildId: "g", questions }) }) as unknown as IQuestionStorage;

const press = (customId: string, footer = "Practice · My Bank · 0/0 right") =>
  ({ guild_id: "g", data: { custom_id: customId }, message: { embeds: [{ footer: { text: footer } }] } }) as never;

describe("practice", () => {
  it("only practises choice questions with a right answer", () => {
    expect(isPracticeQuestion(q("a"))).toBe(true);
    expect(isPracticeQuestion(q("b", { type: "typed" }))).toBe(false);
    expect(isPracticeQuestion(q("c", { correctAnswerId: "missing" }))).toBe(false);
    expect(isPracticeQuestion(q("d", { question: " " }))).toBe(false);
  });

  it("carries the score in the buttons and the bank in the footer", () => {
    const card = buildPracticeCard("My · Bank", q("a"), 2, 3, "✅ Right!");
    expect(card.components[0]!.components[0]!.custom_id).toBe("practice_a_a-r_2_3");
    expect(card.embeds[0]!.title).toBe(`🎯 Practice question 4 of ${PracticeLength}`);
    expect(card.embeds[0]!.description!.startsWith("✅ Right!")).toBe(true);
    expect(bankFromFooter(card.embeds[0]!.footer!.text)).toBe("My · Bank");
    expect(bankFromFooter("something else")).toBeUndefined();
  });

  it("avoids repeating the question just asked", () => {
    expect(pickPracticeQuestion([q("a"), q("b")], "a", () => 0)!.questionId).toBe("b");
    expect(pickPracticeQuestion([q("a")], "a")!.questionId).toBe("a");
    expect(pickPracticeQuestion([])).toBeUndefined();
  });

  it("starts privately with a question from the bank", async () => {
    const command = new PracticeCommand(storage([q("a"), q("t", { type: "typed" })]));
    const response = await command.execute({
      guild_id: "g",
      data: { options: [{ name: "bankname", type: ApplicationCommandOptionType.String, value: "My Bank" }] },
    } as never);

    expect(response.type).toBe(InteractionResponseType.ChannelMessageWithSource);
    const data = (response as { data: { flags: number; embeds: { description: string }[] } }).data;
    expect(data.flags).toBe(MessageFlags.Ephemeral);
    expect(data.embeds[0]!.description).toContain("**a?**");
  });

  it("explains a bank with nothing to practise", async () => {
    const command = new PracticeCommand(storage([q("t", { type: "typed" })]));
    const response = await command.execute({
      guild_id: "g",
      data: { options: [{ name: "bankname", type: ApplicationCommandOptionType.String, value: "My Bank" }] },
    } as never);
    expect((response as { data: { content: string } }).data.content).toBe("My Bank has no multiple-choice questions to practise.");
  });

  it("marks an answer and moves to the next question", async () => {
    const command = new PracticeCommand(storage([q("a"), q("b")]));
    const response = await command.handleComponent(press("practice_a_a-w_1_2"));

    expect(response.type).toBe(InteractionResponseType.UpdateMessage);
    const embed = (response as { data: { embeds: { description: string; footer: { text: string } }[] } }).data.embeds[0]!;
    expect(embed.description).toContain("❌ The answer was **Right**.\n-# Because a");
    expect(embed.description).toContain("**b?**");
    expect(embed.footer.text).toBe("Practice · My Bank · 1/3 right");
  });

  it("shows the final score after the last question", async () => {
    const command = new PracticeCommand(storage([q("a"), q("b")]));
    const response = await command.handleComponent(press(`practice_a_a-r_${PracticeLength - 1}_${PracticeLength - 1}`));
    const data = (response as { data: { embeds: { title: string; description: string }[]; components: unknown[] } }).data;
    expect(data.embeds[0]!.title).toBe("🎯 Practice complete");
    expect(data.embeds[0]!.description).toContain(`You got **${PracticeLength} of ${PracticeLength}** right. Perfect! 🎉`);
    expect(data.components).toEqual([]);
  });

  it("explains an expired or changed practice run", async () => {
    const command = new PracticeCommand(storage([q("b")]));
    expect(JSON.stringify(await command.handleComponent(press("practice_a_a-r_0_0", "old")))).toContain("expired");
    expect(JSON.stringify(await command.handleComponent(press("practice_a_a-r_0_0")))).toContain("removed");
  });
});
