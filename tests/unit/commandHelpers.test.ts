import { describe, expect, it } from "vitest";
import { ComponentType, TextInputStyle } from "discord-api-types/v10";
import { createImageUpload, createLabeledTextInput, getUploadedFileUrl } from "../../src/util/commandHelpers.js";
import { getComponentValue } from "../../src/util/interactionHelpers.js";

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

  it("creates an optional single-file image upload", () => {
    const json = createImageUpload("image", "Picture", "Optional").toJSON() as any;
    expect(json.label).toBe("Picture");
    expect(json.component).toEqual({
      type: ComponentType.FileUpload,
      custom_id: "image",
      min_values: 0,
      max_values: 1,
      required: false,
    });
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
