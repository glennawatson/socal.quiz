import { ComponentType, TextInputStyle, type APIModalSubmission } from "discord-api-types/v10";
import { FileUploadBuilder, LabelBuilder, TextInputBuilder } from "@discordjs/builders";

/**
 * Creates a modal text input wrapped in a Label, the layout Discord uses for modal fields.
 *
 * @param customId - The custom ID used to identify this input in interaction data.
 * @param label - The field name shown above the input (at most 45 characters).
 * @param style - The text input style (short single-line or paragraph multi-line).
 * @param options - Optional help text, pre-filled value, and whether the field is required (default `true`).
 * @returns The label holding the text input.
 */
export function createLabeledTextInput(
  customId: string,
  label: string,
  style: TextInputStyle,
  options: {
    description?: string | undefined;
    value?: string | undefined;
    required?: boolean | undefined;
    maxLength?: number | undefined;
  } = {},
): LabelBuilder {
  const { description, value, required = true, maxLength } = options;
  const input = new TextInputBuilder({ type: ComponentType.TextInput, custom_id: customId, style, required });
  if (maxLength !== undefined) {
    input.setMaxLength(Math.min(maxLength, ModalLimits.Value));
  }
  if (value) {
    // Discord rejects a longer pre-filled value, which would stop the modal opening at all.
    input.setValue(value.slice(0, maxLength ?? ModalLimits.Value));
  }

  const labelBuilder = new LabelBuilder().setLabel(label.slice(0, ModalLimits.Label)).setTextInputComponent(input);
  return description ? labelBuilder.setDescription(description.slice(0, ModalLimits.Description)) : labelBuilder;
}

/** Discord's modal limits: a Label's text and description, and a text input's value. */
export const ModalLimits = { Label: 45, Description: 100, Value: 4000 } as const satisfies Record<string, number>;

/**
 * Creates an optional single-image upload field for a modal, so a quizmaster can attach a picture from Discord.
 *
 * @param customId - The custom ID used to find the upload in the submission.
 * @param label - The field name shown above the upload (at most 45 characters).
 * @param description - Help text shown under the field name.
 * @returns The label holding the file upload.
 */
export function createImageUpload(customId: string, label: string, description: string): LabelBuilder {
  return new LabelBuilder()
    .setLabel(label)
    .setDescription(description)
    .setFileUploadComponent(
      // file_types only filters by extension; the file is still checked when it is downloaded.
      new FileUploadBuilder().setCustomId(customId).setMinValues(0).setMaxValues(1).setRequired(false).setFileTypes("image"),
    );
}

/**
 * Finds the URL of a file uploaded through a modal's file upload field.
 *
 * @param submission - The modal submission data.
 * @param customId - The file upload's custom ID.
 * @returns The Discord CDN URL of the first uploaded file, or `undefined` if none was uploaded.
 */
export function getUploadedFileUrl(submission: APIModalSubmission, customId: string): string | undefined {
  for (const row of submission.components) {
    if (row.type === ComponentType.Label && row.component.custom_id === customId) {
      const component = row.component;
      const attachmentId = component.type === ComponentType.FileUpload ? component.values[0] : undefined;
      return attachmentId ? submission.resolved?.attachments?.[attachmentId]?.url : undefined;
    }
  }
  return undefined;
}
