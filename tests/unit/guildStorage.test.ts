import { describe, it, expect, beforeEach, vi } from "vitest";
import { RestError, TableClient } from "@azure/data-tables";
import { GuildStorage } from "../../src/util/guildStorage.ts";

vi.mock("@azure/data-tables", async () => {
  const actual =
    await vi.importActual<typeof import("@azure/data-tables")>(
      "@azure/data-tables",
    );
  return {
    ...actual,
    TableClient: {
      fromConnectionString: vi.fn(),
    },
  };
});

describe("GuildStorage", () => {
  let guildStorage: GuildStorage;
  let tableClientMock: any;

  beforeEach(() => {
    tableClientMock = {
      getEntity: vi.fn(),
      upsertEntity: vi.fn(),
    };

    guildStorage = new GuildStorage(undefined, tableClientMock);
  });

  describe("constructor", () => {
    it("should use the provided TableClient instance if provided", () => {
      const customTableClient = {
        getEntity: vi.fn(),
        upsertEntity: vi.fn(),
      };
      const storage = new GuildStorage(undefined, customTableClient as any);
      expect(storage["guildClient"]).toBe(customTableClient);
    });

    it("should create a TableClient instance using the connection string if no client is provided", () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING =
        "DefaultEndpointsProtocol=https;AccountName=mockAccount;AccountKey=mockKey;";
      new GuildStorage();
      expect(TableClient.fromConnectionString).toHaveBeenCalledWith(
        process.env.AZURE_STORAGE_CONNECTION_STRING,
        "GuildRegistrations",
      );
    });

    it("should throw an error if no connection string is provided", () => {
      delete process.env.AZURE_STORAGE_CONNECTION_STRING;
      expect(() => new GuildStorage()).toThrow("Invalid connection string");
    });
  });

  describe("command registration", () => {
    it("lists the guilds the bot has set up", async () => {
      tableClientMock.listEntities = vi.fn(async function* () {
        yield { rowKey: "g1" };
        yield { rowKey: "g2" };
      });
      expect(await guildStorage.listRegisteredGuilds()).toEqual(["g1", "g2"]);
      expect(tableClientMock.listEntities).toHaveBeenCalledWith({ queryOptions: { filter: "PartitionKey eq 'RegisteredGuilds'" } });
    });

    it("keeps the fingerprint of the commands last registered", async () => {
      await guildStorage.setCommandVersion("v2");
      expect(tableClientMock.upsertEntity).toHaveBeenCalledWith({ partitionKey: "Application", rowKey: "Commands", version: "v2" }, "Replace");

      tableClientMock.getEntity.mockResolvedValueOnce({ version: "v2" });
      expect(await guildStorage.getCommandVersion()).toBe("v2");
      expect(tableClientMock.getEntity).toHaveBeenCalledWith("Application", "Commands");
    });

    it("has no fingerprint before the first registration, and passes other errors on", async () => {
      tableClientMock.getEntity.mockRejectedValueOnce(new RestError("missing", { statusCode: 404 }));
      expect(await guildStorage.getCommandVersion()).toBeUndefined();

      tableClientMock.getEntity.mockRejectedValueOnce(new RestError("busy", { statusCode: 503 }));
      await expect(guildStorage.getCommandVersion()).rejects.toThrow("busy");
      tableClientMock.getEntity.mockRejectedValueOnce(new Error("offline"));
      await expect(guildStorage.getCommandVersion()).rejects.toThrow("offline");
    });
  });

  describe("isGuildRegistered", () => {
    it("should return true if the guild is registered", async () => {
      tableClientMock.getEntity.mockResolvedValue({
        partitionKey: "RegisteredGuilds",
        rowKey: "guild-id",
      });

      const result = await guildStorage.isGuildRegistered("guild-id");

      expect(result).toBe(true);
      expect(tableClientMock.getEntity).toHaveBeenCalledWith(
        "RegisteredGuilds",
        "guild-id",
      );
    });

    it("should return false if the guild is not registered", async () => {
      tableClientMock.getEntity.mockRejectedValue(
        new RestError("404", { statusCode: 404 }),
      );

      const result = await guildStorage.isGuildRegistered("guild-id");

      expect(result).toBe(false);
      expect(tableClientMock.getEntity).toHaveBeenCalledWith(
        "RegisteredGuilds",
        "guild-id",
      );
    });

    it("should throw an error if there is an error other than 404", async () => {
      tableClientMock.getEntity.mockRejectedValue(
        new RestError("Internal Server Error", { statusCode: 500 }),
      );

      await expect(guildStorage.isGuildRegistered("guild-id")).rejects.toThrow(
        "Internal Server Error",
      );
      expect(tableClientMock.getEntity).toHaveBeenCalledWith(
        "RegisteredGuilds",
        "guild-id",
      );
    });
  });

  describe("markGuildAsRegistered", () => {
    it("should mark the guild as registered", async () => {
      await guildStorage.markGuildAsRegistered("guild-id");

      expect(tableClientMock.upsertEntity).toHaveBeenCalledWith({
        partitionKey: "RegisteredGuilds",
        rowKey: "guild-id",
      });
    });
  });
});
