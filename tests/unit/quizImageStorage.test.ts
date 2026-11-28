import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isAllowedImageSource, QuizImageStorage } from "../../src/util/quizImageStorage.ts";

/** A Discord attachment link, one of the two places pictures may come from. */
const IMAGE_URL = "https://cdn.discordapp.com/attachments/1/2/picture.png";
import { fileTypeFromBuffer } from "file-type";
import {
  BlobServiceClient,
  generateBlobSASQueryParameters,
  SASQueryParameters,
} from "@azure/storage-blob";
import { ImageType } from "../../src/util/IQuestionStorage.interfaces.ts";

vi.mock("@azure/storage-blob", () => ({
  BlobServiceClient: {
    fromConnectionString: vi.fn(),
  },
  StorageSharedKeyCredential: vi.fn(),
  generateBlobSASQueryParameters: vi.fn(),
  BlobSASPermissions: {
    parse: vi.fn(),
  },
}));

vi.mock("file-type", () => ({
  fileTypeFromBuffer: vi.fn(),
}));

global.fetch = vi.fn();

const sharpMock = {
  resize: vi.fn().mockReturnThis(),
  jpeg: vi.fn().mockReturnThis(),
  toBuffer: vi.fn().mockResolvedValue(Buffer.from("optimized-image-buffer")),
};

vi.mock("sharp", () => ({
  default: () => sharpMock,
}));

describe("QuizImageStorage", () => {
  let quizImageStorage: QuizImageStorage;
  let blobServiceClientMock: any;
  let previousStorageAccountKey: string | undefined;
  let previousStorageAccountName: string | undefined;

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();

    sharpMock.resize.mockClear();
    sharpMock.jpeg.mockClear();
    sharpMock.toBuffer.mockClear();

    sharpMock.toBuffer.mockResolvedValue(Buffer.from("optimized-image-buffer"));

    previousStorageAccountKey = process.env.AZURE_STORAGE_ACCOUNT_KEY;
    previousStorageAccountName = process.env.AZURE_STORAGE_ACCOUNT_NAME;

    blobServiceClientMock = {
      getContainerClient: vi.fn().mockReturnValue({
        getBlockBlobClient: vi.fn().mockReturnValue({
          url: "mock-url",
          uploadData: vi.fn().mockResolvedValue(undefined),
        }),
      }),
    };

    quizImageStorage = new QuizImageStorage(
      "mock-connection-string",
      "mock-key",
      "mock-name",
      blobServiceClientMock,
    );

    vi.mocked(fileTypeFromBuffer).mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
    if (previousStorageAccountKey) {
      process.env.AZURE_STORAGE_ACCOUNT_KEY = previousStorageAccountKey;
    } else {
      delete process.env.AZURE_STORAGE_ACCOUNT_KEY;
    }

    if (previousStorageAccountName) {
      process.env.AZURE_STORAGE_ACCOUNT_NAME = previousStorageAccountName;
    } else {
      delete process.env.AZURE_STORAGE_ACCOUNT_NAME;
    }
  });

  describe("constructor", () => {
    it("should throw an error if connection string is missing", () => {
      expect(() => {
        new QuizImageStorage(undefined, "mock-key", "mock-name");
      }).toThrow("invalid connection string");
    });

    it("should throw an error if storage account key is missing", () => {
      delete process.env.AZURE_STORAGE_ACCOUNT_KEY;
      expect(() => {
        new QuizImageStorage("mock-connection-string");
      }).toThrow("invalid storage account key");
    });

    it("should throw an error if storage account name is missing", () => {
      delete process.env.AZURE_STORAGE_ACCOUNT_NAME;
      expect(() => {
        new QuizImageStorage("mock-connection-string", "mock-key");
      }).toThrow("invalid storage account name");
    });

    it("should create default client when connection string is provided", () => {
      new QuizImageStorage("mock-connection-string", "mock-key", "mock-name");
      expect(BlobServiceClient.fromConnectionString).toHaveBeenCalledWith(
        "mock-connection-string",
      );
    });

    it("should use provided client when it is specified", () => {
      const customBlobServiceClient = {
        getContainerClient: vi.fn().mockReturnValue({
          getBlockBlobClient: vi.fn().mockReturnValue({
            url: "custom-mock-url",
            uploadData: vi.fn(),
          }),
        }),
      };

      const storage = new QuizImageStorage(
        "mock-connection-string",
        "mock-key",
        "mock-name",
        customBlobServiceClient as any,
      );

      expect((storage as any)["blobImageClient"]).toBe(customBlobServiceClient);
    });
  });

  describe("downloadAndValidateImageForDiscord", () => {
    it("should throw an error if image optimization fails", async () => {
      const mockImageBuffer = Buffer.from("mock-image-buffer");

      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        headers: {
          get: () => mockImageBuffer.length.toString(),
        },
        body: {
          getReader: () => ({
            read: () => Promise.resolve({ value: mockImageBuffer, done: true }),
          }),
        },
      } as unknown as Response);

      vi.mocked(fileTypeFromBuffer).mockResolvedValueOnce({
        mime: "image/jpeg",
      } as any);

      sharpMock.toBuffer.mockRejectedValueOnce(new Error("Image optimization failed"));

      await expect(
        quizImageStorage.downloadAndValidateImageForDiscord(
          IMAGE_URL,
          "guild1",
          "question1",
          ImageType.Question,
        ),
      ).rejects.toThrow("Image optimization failed");
    });

    it("should download and validate an image with chunking", async () => {
      const mockImageBuffer = Buffer.from("mock-image-buffer");
      const chunk1 = mockImageBuffer.subarray(0, mockImageBuffer.length / 2);
      const chunk2 = mockImageBuffer.subarray(mockImageBuffer.length / 2);

      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        headers: {
          get: () => null,
        },
        body: {
          getReader: () => ({
            read: vi
              .fn()
              .mockResolvedValueOnce({ done: false, value: chunk1 })
              .mockResolvedValueOnce({ done: false, value: chunk2 })
              .mockResolvedValueOnce({ done: true }),
          }),
        },
      } as unknown as Response);

      vi.mocked(fileTypeFromBuffer).mockResolvedValueOnce({
        mime: "image/jpeg",
      } as any);

      const url = await quizImageStorage.downloadAndValidateImageForDiscord(
        IMAGE_URL,
        "guild1",
        "question1",
        ImageType.Question,
      );

      expect(url).toBe("guild1/question1-QuestionImage");
    });

    it("should throw an error if image size exceeds Discord's limit during chunking", async () => {
      const mockImageBuffer = Buffer.alloc(9 * 1024 * 1024);
      const chunk = mockImageBuffer.subarray(0, mockImageBuffer.length);

      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        headers: {
          get: () => null,
        },
        body: {
          getReader: () => ({
            read: vi
              .fn()
              .mockResolvedValueOnce({ done: false, value: chunk })
              .mockResolvedValueOnce({ done: true }),
          }),
        },
      } as unknown as Response);

      await expect(
        quizImageStorage.downloadAndValidateImageForDiscord(
          IMAGE_URL,
          "guild1",
          "question1",
          ImageType.Question,
        ),
      ).rejects.toThrow("Image size exceeds Discord's 8MB limit.");
    });

    it("should refuse a download whose chunks are not bytes", async () => {
      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        headers: { get: () => null },
        body: { getReader: () => ({ read: vi.fn().mockResolvedValueOnce({ done: false, value: "text" }) }) },
      } as unknown as Response);

      await expect(
        quizImageStorage.downloadAndValidateImageForDiscord(IMAGE_URL, "guild1", "question1", ImageType.Question),
      ).rejects.toThrow(`Unexpected data while downloading ${IMAGE_URL}`);
    });

    it("should download and validate an image", async () => {
      const mockImageBuffer = Buffer.from("mock-image-buffer");
      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        headers: {
          get: () => mockImageBuffer.length.toString(),
        },
        body: {
          getReader: () => ({
            read: () => Promise.resolve({ value: mockImageBuffer, done: true }),
          }),
        },
      } as unknown as Response);

      vi.mocked(fileTypeFromBuffer).mockResolvedValueOnce({
        mime: "image/jpeg",
      } as any);

      const url = await quizImageStorage.downloadAndValidateImageForDiscord(
        IMAGE_URL,
        "guild1",
        "question1",
        ImageType.Question,
      );

      // Stored under the guild, so another guild reusing the question ID cannot overwrite it.
      expect(url).toBe("guild1/question1-QuestionImage");
      const container = blobServiceClientMock.getContainerClient.mock.results.at(-1).value;
      expect(container.getBlockBlobClient).toHaveBeenCalledWith("guild1/question1-QuestionImage.jpg");
    });

    it("refuses pictures from anywhere but an uploaded file or a Discord attachment", async () => {
      global.fetch = vi.fn();
      for (const url of ["https://example.com/a.png", "http://cdn.discordapp.com/a.png", "file:///etc/passwd", "not a url"]) {
        await expect(
          quizImageStorage.downloadAndValidateImageForDiscord(url, "guild1", "question1", ImageType.Question),
        ).rejects.toThrow("Pictures must be uploaded from a file or attached in Discord.");
      }
      expect(global.fetch).not.toHaveBeenCalled();
      expect(isAllowedImageSource("data:image/png;base64,AAAA")).toBe(true);
      expect(isAllowedImageSource("https://media.discordapp.net/attachments/1/2/a.png")).toBe(true);
    });

    it("should throw an error if the image is too large", async () => {
      const mockImageBuffer = Buffer.alloc(9 * 1024 * 1024);
      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        headers: {
          get: () => mockImageBuffer.length.toString(),
        },
        body: {
          getReader: () => ({
            read: () => Promise.resolve({ value: mockImageBuffer, done: true }),
          }),
        },
      } as unknown as Response);

      await expect(
        quizImageStorage.downloadAndValidateImageForDiscord(
          IMAGE_URL,
          "guild1",
          "question1",
          ImageType.Question,
        ),
      ).rejects.toThrow("Image size exceeds Discord's 8MB limit.");
    });

    it("should throw an error if the image type is invalid", async () => {
      const mockImageBuffer = Buffer.from("mock-image-buffer");

      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        headers: {
          get: () => mockImageBuffer.length.toString(),
        },
        body: {
          getReader: () => ({
            read: () => Promise.resolve({ value: mockImageBuffer, done: true }),
          }),
        },
      } as unknown as Response);

      vi.mocked(fileTypeFromBuffer).mockResolvedValueOnce({
        mime: "image/bmp",
      } as any);

      await expect(
        quizImageStorage.downloadAndValidateImageForDiscord(
          IMAGE_URL,
          "guild1",
          "question1",
          ImageType.Question,
        ),
      ).rejects.toThrow("Invalid image file type for Discord.");
    });

    it("should throw an error if the fetch response is not ok", async () => {
      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 404,
        statusText: "Not Found",
      } as unknown as Response);

      await expect(
        quizImageStorage.downloadAndValidateImageForDiscord(
          IMAGE_URL,
          "guild1",
          "question1",
          ImageType.Question,
        ),
      ).rejects.toThrow("Failed to fetch image: 404 Not Found");
    });

    it("should throw an error if imageStream is not available", async () => {
      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        headers: {
          get: () => "1024",
        },
        body: null,
      } as unknown as Response);

      await expect(
        quizImageStorage.downloadAndValidateImageForDiscord(
          IMAGE_URL,
          "guild1",
          "question1",
          ImageType.Question,
        ),
      ).rejects.toThrow(`Unable to download the file from the URL ${IMAGE_URL}`);
    });
  });

  describe("getPresignedUrl", () => {
    it("should return a presigned URL", async () => {
      const mockUrl = "mock-url";
      const mockSasToken = "mock-sas-token";

      const blockBlobClientMock = {
        url: mockUrl,
      };

      const containerClientMock = {
        getBlockBlobClient: vi.fn().mockReturnValue(blockBlobClientMock),
      };

      blobServiceClientMock.getContainerClient.mockReturnValue(
        containerClientMock,
      );

      const mockSASQueryParameters: SASQueryParameters = {
        version: "2020-02-10",
        signature: "mock-signature",
        ipRange: undefined,
        startsOn: new Date(),
        expiresOn: new Date(new Date().valueOf() + 86400 * 1000),
        permissions: "r",
        cacheControl: "",
        contentDisposition: "",
        contentEncoding: "",
        contentLanguage: "",
        contentType: "",
        toString: vi.fn().mockReturnValue(mockSasToken),
      } as unknown as SASQueryParameters;

      vi.mocked(generateBlobSASQueryParameters).mockReturnValue(
        mockSASQueryParameters,
      );

      const url = await quizImageStorage.getPresignedUrl(
        "container",
        "partition",
      );

      expect(url).toBe(`${mockUrl}?${mockSasToken}`);
      expect(containerClientMock.getBlockBlobClient).toHaveBeenCalledWith(
        "partition.jpg",
      );
      expect(mockSASQueryParameters.toString).toHaveBeenCalled();
    });
  });

  describe("guild pictures", () => {
    /** Points the blob client at a picture that exists under its guild, or only under its old name. */
    const blobs = (scopedExists: boolean) => {
      const getBlockBlobClient = vi.fn((name: string) => ({
        url: `https://blob/${name}`,
        exists: vi.fn().mockResolvedValue(scopedExists),
      }));
      blobServiceClientMock.getContainerClient.mockReturnValue({ getBlockBlobClient });
      vi.mocked(generateBlobSASQueryParameters).mockReturnValue({ toString: () => "sas" } as never);
      return getBlockBlobClient;
    };

    it("signs a guild's own picture", async () => {
      blobs(true);
      expect(await quizImageStorage.getQuestionImagePresignedUrl("guild1", "question1")).toBe(
        "https://blob/guild1/question1-QuestionImage.jpg?sas",
      );
      expect(await quizImageStorage.getExplanationImagePresignedUrl("guild1", "question1")).toBe(
        "https://blob/guild1/question1-ExplanationImage.jpg?sas",
      );
      expect(await quizImageStorage.getAnswerImagePresignedUrl("guild1", "question1", "answer1")).toBe(
        "https://blob/guild1/question1-answer1-AnswerImage.jpg?sas",
      );
    });

    it("finds a picture saved before pictures were kept per guild by its old name", async () => {
      blobs(false);
      expect(await quizImageStorage.getQuestionImagePresignedUrl("guild1", "question1")).toBe(
        "https://blob/question1-QuestionImage.jpg?sas",
      );
    });
  });

  describe("uploadImageBuffer", () => {
    it("should upload a buffer to blob storage", async () => {
      const buffer = Buffer.from("test-image-data");
      const uploadDataMock = vi.fn().mockResolvedValue(undefined);

      blobServiceClientMock.getContainerClient.mockReturnValue({
        getBlockBlobClient: vi.fn().mockReturnValue({
          uploadData: uploadDataMock,
        }),
      });

      await quizImageStorage.uploadImageBuffer(
        buffer,
        "test-container",
        "test-blob.jpg",
      );

      expect(blobServiceClientMock.getContainerClient).toHaveBeenCalledWith(
        "test-container",
      );
      expect(uploadDataMock).toHaveBeenCalledWith(buffer);
    });
  });

  describe("downloadAndValidateAnswerImage", () => {
    it("should download and validate an answer image", async () => {
      const mockImageBuffer = Buffer.from("mock-image-buffer");

      global.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        headers: {
          get: () => mockImageBuffer.length.toString(),
        },
        body: {
          getReader: () => ({
            read: () => Promise.resolve({ value: mockImageBuffer, done: true }),
          }),
        },
      } as unknown as Response);

      vi.mocked(fileTypeFromBuffer).mockResolvedValueOnce({
        mime: "image/jpeg",
      } as any);

      const url = await quizImageStorage.downloadAndValidateAnswerImage(
        IMAGE_URL,
        "guild1",
        "question1",
        "answer1",
      );

      expect(url).toBe("guild1/question1-answer1-AnswerImage");
    });
  });
});
