import {
  BlobSASPermissions,
  BlobServiceClient,
  generateBlobSASQueryParameters,
  StorageSharedKeyCredential,
} from "@azure/storage-blob";
import { Temporal } from "temporal-polyfill";
import { throwError } from "./errorHelpers.ts";
import { ImageType } from "./IQuestionStorage.interfaces.ts";
import { fileTypeFromBuffer } from "file-type";
import sharp from "sharp";
import type { IQuizImageStorage } from "./IQuizImageStorage.interfaces.ts";

const MAX_FILE_SIZE_BYTES = 8 * 1024 * 1024; // 8MB for Discord
const VALID_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
];

/** Hosts Discord serves uploaded attachments from. */
const DiscordAttachmentHosts: ReadonlySet<string> = new Set(["cdn.discordapp.com", "media.discordapp.net"]);

/**
 * Whether the bot may download a picture from a URL. Pictures come from the website as data URLs read from a file,
 * or from Discord as attachment links; fetching anything else would let a quizmaster make the server request any
 * address, including internal ones.
 *
 * @param imageUrl - The picture's URL.
 * @returns True for an image data URL or an HTTPS link on Discord's attachment hosts.
 */
export function isAllowedImageSource(imageUrl: string): boolean {
  if (imageUrl.startsWith("data:image/")) return true;
  try {
    const url = new URL(imageUrl);
    return url.protocol === "https:" && DiscordAttachmentHosts.has(url.hostname);
  } catch {
    return false;
  }
}

/**
 * Builds the identity of a question's picture from its question ID and image type.
 *
 * @param questionId - The question identifier.
 * @param imageType - The type of image (question or explanation).
 * @returns The picture's identity, before it is scoped to a guild.
 */
function getImageKey(questionId: string, imageType: ImageType): string {
  return `${questionId}-${imageType}`;
}

/**
 * Builds the identity of an answer's picture.
 *
 * @param questionId - The question identifier.
 * @param answerId - The answer identifier.
 * @returns The picture's identity, before it is scoped to a guild.
 */
function getAnswerImageKey(questionId: string, answerId: string): string {
  return `${questionId}-${answerId}-${ImageType.Answer}`;
}

/**
 * Builds a picture's blob name inside its guild. Pictures are kept under their guild so one guild cannot overwrite
 * another's by reusing a question ID, which is visible in the bot's button IDs.
 *
 * @param guildId - The guild the question belongs to.
 * @param imageKey - The picture's identity.
 * @returns The blob name, without the extension.
 */
export function scopedImageKey(guildId: string, imageKey: string): string {
  return `${guildId}/${imageKey}`;
}

/** Manages quiz image storage in Azure Blob Storage, including upload, optimization, and pre-signed URL generation. */
export class QuizImageStorage implements IQuizImageStorage {
  private blobImageClient: BlobServiceClient;
  private readonly storageAccountKey: string;
  private readonly storageAccountName: string;

  /**
   * Initializes the image storage client using a connection string or an injected BlobServiceClient.
   *
   * @param connectionString - The Azure Storage connection string.
   * @param storageAccountKey - The Azure Storage account key for SAS generation.
   * @param storageAccountName - The Azure Storage account name for SAS generation.
   * @param blobServiceClient - An optional pre-constructed BlobServiceClient instance.
   */
  constructor(
    connectionString?: string  ,
    storageAccountKey: string = process.env
      .AZURE_STORAGE_ACCOUNT_KEY ?? throwError("invalid storage account key"),
    storageAccountName: string = process.env
      .AZURE_STORAGE_ACCOUNT_NAME ?? throwError("invalid storage account name"),
    blobServiceClient?: BlobServiceClient,
  ) {
    this.storageAccountKey = storageAccountKey;
    this.storageAccountName = storageAccountName;
    if (!blobServiceClient) {
      if (!connectionString) {
        throw new Error("invalid connection string");
      }

      this.blobImageClient =
        BlobServiceClient.fromConnectionString(connectionString);
    } else {
      this.blobImageClient = blobServiceClient;
    }
  }

  /**
   * Downloads an image, validates its type and size, optimizes it with sharp, and stores it under its guild.
   *
   * @param imageUrl - The image's data URL or Discord attachment link.
   * @param guildId - The guild the question belongs to.
   * @param questionId - The question identifier.
   * @param imageType - The type of image being stored.
   * @returns The stored picture's key.
   */
  public async downloadAndValidateImageForDiscord(
    imageUrl: string,
    guildId: string,
    questionId: string,
    imageType: ImageType,
  ): Promise<string> {
    return await this.storeImage(imageUrl, imageType, scopedImageKey(guildId, getImageKey(questionId, imageType)));
  }

  /**
   * Downloads, checks, shrinks and stores a picture.
   *
   * @param imageUrl - The image's data URL or Discord attachment link.
   * @param containerName - The container to store it in.
   * @param key - The blob name, without the extension.
   * @returns The key.
   */
  private async storeImage(imageUrl: string, containerName: string, key: string): Promise<string> {
    if (!isAllowedImageSource(imageUrl)) {
      throw new Error("Pictures must be uploaded from a file or attached in Discord.");
    }

    const response = await fetch(imageUrl);
    if (!response.ok) {
      throw new Error(
        `Failed to fetch image: ${response.status} ${response.statusText}`,
      );
    }

    const contentLengthHeader = response.headers.get("content-length");
    if (contentLengthHeader) {
      const contentLength = parseInt(contentLengthHeader, 10);
      if (contentLength > MAX_FILE_SIZE_BYTES) {
        throw new Error("Image size exceeds Discord's 8MB limit.");
      }
    }

    const imageStream = response.body;
    if (!imageStream) {
      throw new Error(`Unable to download the file from the URL ${imageUrl}`);
    }

    // Read in chunks so a body without Content-Length is still stopped once it passes Discord's limit.
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    const reader = imageStream.getReader();
    for (let result = await reader.read(); !result.done; result = await reader.read()) {
      const chunk: unknown = result.value;
      if (!(chunk instanceof Uint8Array)) {
        throw new Error(`Unexpected data while downloading ${imageUrl}`);
      }
      totalBytes += chunk.length;
      if (totalBytes > MAX_FILE_SIZE_BYTES) {
        throw new Error("Image size exceeds Discord's 8MB limit.");
      }
      chunks.push(chunk);
    }

    const buffer = Buffer.concat(chunks);

    // Validate file type
    const fileTypeResult = await fileTypeFromBuffer(buffer);
    if (!fileTypeResult || !VALID_IMAGE_TYPES.includes(fileTypeResult.mime)) {
      throw new Error("Invalid image file type for Discord.");
    }

    // Optimize image using sharp
    const optimizedImageBuffer = await sharp(buffer)
      .resize(1000, undefined, { withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer();

    const containerClient = this.blobImageClient.getContainerClient(containerName);
    await containerClient.getBlockBlobClient(`${key}.jpg`).uploadData(optimizedImageBuffer);
    return key;
  }

  /**
   * Generates a read-only pre-signed URL for a blob, valid for 24 hours.
   *
   * @param containerName - The blob container name.
   * @param partitionKey - The partition key identifying the blob.
   * @returns A pre-signed URL with read access.
   */
  getPresignedUrl(
    containerName: string,
    partitionKey: string,
  ): Promise<string> {
    const containerClient =
      this.blobImageClient.getContainerClient(containerName);
    const blockBlobClient = containerClient.getBlockBlobClient(
      `${partitionKey}.jpg`,
    );

    // The storage SDK takes Date objects, so the times are worked out with Temporal and converted at the call.
    const now = Temporal.Now.instant();
    const sasOptions = {
      containerName: containerName,
      blobName: `${partitionKey}.jpg`,
      permissions: BlobSASPermissions.parse("r"),
      startsOn: new Date(now.epochMilliseconds),
      // Discord shows the picture during the game, so a day is ample.
      expiresOn: new Date(now.add({ hours: 24 }).epochMilliseconds),
    };

    const sharedKeyCredential = new StorageSharedKeyCredential(
      this.storageAccountName,
      this.storageAccountKey,
    );

    const sasToken = generateBlobSASQueryParameters(
      sasOptions,
      sharedKeyCredential,
    ).toString();
    return Promise.resolve(`${blockBlobClient.url}?${sasToken}`);
  }

  /**
   * Signs a link to a guild's picture. Pictures saved before they were kept per guild are still found by their old,
   * unscoped name, which nothing writes to any more.
   *
   * @param containerName - The picture's container.
   * @param guildId - The guild the question belongs to.
   * @param imageKey - The picture's identity.
   * @returns A pre-signed URL for the picture.
   */
  private async guildImageUrl(containerName: string, guildId: string, imageKey: string): Promise<string> {
    const scoped = scopedImageKey(guildId, imageKey);
    const exists = await this.blobImageClient.getContainerClient(containerName).getBlockBlobClient(`${scoped}.jpg`).exists();
    return await this.getPresignedUrl(containerName, exists ? scoped : imageKey);
  }

  /**
   * Returns a pre-signed URL for a question's picture.
   *
   * @param guildId - The guild the question belongs to.
   * @param questionId - The question identifier.
   * @returns A pre-signed URL for the question image.
   */
  async getQuestionImagePresignedUrl(guildId: string, questionId: string): Promise<string> {
    return await this.guildImageUrl(ImageType.Question, guildId, getImageKey(questionId, ImageType.Question));
  }

  /**
   * Returns a pre-signed URL for a question's explanation picture.
   *
   * @param guildId - The guild the question belongs to.
   * @param questionId - The question identifier.
   * @returns A pre-signed URL for the explanation image.
   */
  async getExplanationImagePresignedUrl(guildId: string, questionId: string): Promise<string> {
    return await this.guildImageUrl(ImageType.Explanation, guildId, getImageKey(questionId, ImageType.Explanation));
  }

  /**
   * Uploads a raw image buffer to the specified container and blob name.
   *
   * @param buffer - The image data to upload.
   * @param containerName - The blob container name.
   * @param blobName - The blob name for the uploaded image.
   * @returns A promise that resolves when the upload completes.
   */
  async uploadImageBuffer(
    buffer: Buffer,
    containerName: string,
    blobName: string,
  ): Promise<void> {
    const containerClient =
      this.blobImageClient.getContainerClient(containerName);
    const blockBlobClient = containerClient.getBlockBlobClient(blobName);
    await blockBlobClient.uploadData(buffer);
  }

  /**
   * Returns a pre-signed URL for an answer's picture.
   *
   * @param guildId - The guild the question belongs to.
   * @param questionId - The question identifier.
   * @param answerId - The answer identifier.
   * @returns A pre-signed URL for the answer image.
   */
  async getAnswerImagePresignedUrl(guildId: string, questionId: string, answerId: string): Promise<string> {
    return await this.guildImageUrl(ImageType.Answer, guildId, getAnswerImageKey(questionId, answerId));
  }

  /**
   * Downloads an answer's picture, validates and optimizes it, and stores it under its guild.
   *
   * @param imageUrl - The image's data URL or Discord attachment link.
   * @param guildId - The guild the question belongs to.
   * @param questionId - The question identifier.
   * @param answerId - The answer identifier.
   * @returns The stored picture's key.
   */
  async downloadAndValidateAnswerImage(
    imageUrl: string,
    guildId: string,
    questionId: string,
    answerId: string,
  ): Promise<string> {
    return await this.storeImage(imageUrl, ImageType.Answer, scopedImageKey(guildId, getAnswerImageKey(questionId, answerId)));
  }
}
