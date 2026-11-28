import {
  type APIInteraction,
  type APIInteractionResponse,
  InteractionResponseType,
  InteractionType,
  MessageFlags,
  type RESTPatchAPIWebhookWithTokenMessageJSONBody,
} from "discord-api-types/v10";

/**
 * Commands whose work can take longer than the 3 seconds Discord allows for an interaction reply,
 * such as starting a quiz (read the bank and settings, stop the old quiz, start the orchestration).
 */
export const DeferredCommandNames = new Set(["start_quiz", "delete_question_bank"]);

/**
 * Forms whose submission can take longer than 3 seconds: adding or editing a question downloads, checks, shrinks
 * and stores its picture before saving.
 */
export const DeferredModalPrefixes = ["add_question_to_bank", "edit_question"] as const;

/**
 * Decides whether an interaction is answered with a deferred reply and finished in the background.
 *
 * @param interaction - The incoming interaction.
 * @returns Whether it is a chat command or form that is slow enough to defer.
 */
export function shouldDefer(interaction: APIInteraction): boolean {
  if (interaction.type === InteractionType.ModalSubmit) {
    const id = interaction.data.custom_id;
    return DeferredModalPrefixes.some((prefix) => id.startsWith(prefix));
  }
  return (
    interaction.type === InteractionType.ApplicationCommand && DeferredCommandNames.has(interaction.data.name)
  );
}

/**
 * The immediate reply for a deferred interaction: Discord shows "thinking…" to the user only.
 *
 * @returns The deferred interaction response.
 */
export function deferredReply(): APIInteractionResponse {
  return {
    type: InteractionResponseType.DeferredChannelMessageWithSource,
    data: { flags: MessageFlags.Ephemeral },
  };
}

/**
 * Turns the response a command would have sent straight away into an edit of the deferred reply.
 * Flags cannot change after the reply is sent, so the reply stays ephemeral.
 *
 * @param response - The command's response.
 * @returns The body for editing the original interaction reply.
 */
export function toFollowUp(response: APIInteractionResponse): RESTPatchAPIWebhookWithTokenMessageJSONBody {
  if (response.type !== InteractionResponseType.ChannelMessageWithSource) {
    return { content: "Done." };
  }

  const { content, embeds, components, allowed_mentions } = response.data;
  return { content, embeds, components, allowed_mentions };
}
