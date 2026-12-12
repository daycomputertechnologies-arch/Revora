import { describe, expect, it } from "vitest";
import { readChainEnv, selectChainKind } from "./config.js";

describe("readChainEnv", () => {
  it("trims values and defaults the network to preview", () => {
    expect(
      readChainEnv({
        INDEXER_URL: "  http://localhost:8080/api/v1/  ",
        YACI_ADMIN_URL: " http://localhost:10000 ",
        BLOCKFROST_PROJECT_ID: "  project  ",
      }),
    ).toEqual({
      indexerUrl: "http://localhost:8080/api/v1/",
      yaciAdminUrl: "http://localhost:10000",
      blockfrostProjectId: "project",
      cardanoNetwork: "preview",
    });
  });

  it("reads an explicit network", () => {
    expect(readChainEnv({ CARDANO_NETWORK: "preprod" }).cardanoNetwork).toBe("preprod");
  });
});

describe("selectChainKind", () => {
  const env = (indexerUrl: string, blockfrostProjectId: string) => ({
    indexerUrl,
    yaciAdminUrl: "",
    blockfrostProjectId,
    cardanoNetwork: "preview",
  });

  it("prefers Yaci when an indexer URL is set", () => {
    expect(selectChainKind(env("http://localhost:8080/api/v1/", "project"))).toBe("yaci");
  });

  it("uses Blockfrost when only a project id is set", () => {
    expect(selectChainKind(env("", "project"))).toBe("blockfrost");
  });

  it("reports missing configuration when both are blank", () => {
    expect(selectChainKind(env("", ""))).toBe("missing");
  });
});
