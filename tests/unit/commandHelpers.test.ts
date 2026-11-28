import { describe, expect, it } from "vitest";
import { ComponentType, TextInputStyle } from "discord-api-types/v10";
import { createImageUpload, createLabeledTextInput, getUploadedFileUrl, ModalLimits } from "../../src/util/commandHelpers.ts";
import { getComponentValue } from "../../src/util/interactionHelpers.ts";

describe("commandHelpers", () => {
  it("wraps a text input in a Label with no deprecated text input label", () => {
    const json = createLabeledTextInput("q", "Question", TextInputStyle.Paragraph, {
      description: "Help",
      value: "Hi",
      required: false,
    }).toJSON();

    expect(json).toEqual({
      type: ComponentType.Label,
      label: "Question",
      description: "Help",
      component: { type: ComponentType.TextInput, custom_id: "q", style: TextInputStyle.Paragraph, required: false, value: "Hi" },
    });
  });

  it("leaves out the description and value when not given, and requires the field by default", () => {
    const json = createLabeledTextInput("q", "Question", TextInputStyle.Short).toJSON() as any;
    expect(json.description).toBeUndefined();
    expect(json.component.value).toBeUndefined();
    expect(json.component.required).toBe(true);
  });

  it("creates an optional single-file upload that only offers images", () => {
    const json = createImageUpload("image", "Picture", "Optional").toJSON() as any;
    expect(json.label).toBe("Picture");
    expect(json.component).toEqual({
      type: ComponentType.FileUpload,
      custom_id: "image",
      min_values: 0,
      max_values: 1,
      required: false,
      file_types: ["image"],
    });
  });

  it("keeps labels, descriptions and pre-filled values within Discord's modal limits", () => {
    const json = createLabeledTextInput("q", "L".repeat(60), TextInputStyle.Paragraph, {
      description: "D".repeat(150),
      value: "V".repeat(5000),
    }).toJSON() as any;
    expect(json.label).toHaveLength(ModalLimits.Label);
    expect(json.description).toHaveLength(ModalLimits.Description);
    expect(json.component.value).toHaveLength(ModalLimits.Value);
  });

  it("caps the answer length and a pre-filled value to it", () => {
    const json = createLabeledTextInput("a", "Answer", TextInputStyle.Short, { value: "x".repeat(300), maxLength: 200 }).toJSON() as any;
    expect(json.component.max_length).toBe(200);
    expect(json.component.value).toHaveLength(200);
  });

  describe("getUploadedFileUrl", () => {
    const submission = (values: string[], attachments?: Record<string, { url: string }>) =>
      ({
        custom_id: "m",
        components: [
          { type: ComponentType.TextDisplay },
          { type: ComponentType.Label, component: { type: ComponentType.TextInput, custom_id: "other", value: "x" } },
          { type: ComponentType.Label, component: { type: ComponentType.FileUpload, custom_id: "image", values } },
        ],
        resolved: attachments ? { attachments } : undefined,
      }) as never;

    it("returns the uploaded file's URL", () => {
      expect(getUploadedFileUrl(submission(["a1"], { a1: { url: "https://cdn/x.png" } }), "image")).toBe("https://cdn/x.png");
    });

    it("returns undefined when nothing was uploaded or the field is missing", () => {
      expect(getUploadedFileUrl(submission([]), "image")).toBeUndefined();
      expect(getUploadedFileUrl(submission(["a1"]), "image")).toBeUndefined();
      expect(getUploadedFileUrl(submission(["a1"], {}), "missing")).toBeUndefined();
    });

    it("returns undefined when the custom ID belongs to a text input", () => {
      expect(getUploadedFileUrl(submission([]), "other")).toBeUndefined();
    });
  });

  it("reads text inputs from Label components and skips other components", () => {
    const components = [
      { type: ComponentType.TextDisplay },
      { type: ComponentType.Label, component: { type: ComponentType.FileUpload, custom_id: "answers", values: [] } },
      { type: ComponentType.Label, component: { type: ComponentType.TextInput, custom_id: "answers", value: "A\nB" } },
    ] as never[];

    expect(getComponentValue(components, "answers")).toBe("A\nB");
  });
});
