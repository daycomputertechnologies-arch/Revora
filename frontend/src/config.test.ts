import { describe, expect, it } from "vitest";
import { readChainEnv, selectChainKind } from "./config.js";

describe("readChainEnv", () => {
  it("trims values and defaults the network to preprod", () => {
    expect(
      readChainEnv({
        INDEXER_URL: "  http://localhost:8080/api/v1/  ",
        YACI_ADMIN_URL: " http://localhost:10000 ",
        BLOCKFROST_URL: " https://cardano-preprod.blockfrost-m1.dmtr.host ",
        BLOCKFROST_PROJECT_ID: "  project  ",
      }),
    ).toEqual({
      indexerUrl: "http://localhost:8080/api/v1/",
      yaciAdminUrl: "http://localhost:10000",
      blockfrostUrl: "https://cardano-preprod.blockfrost-m1.dmtr.host",
      blockfrostProjectId: "project",
      cardanoNetwork: "preprod",
    });
  });

  it("reads an explicit network", () => {
    expect(readChainEnv({ CARDANO_NETWORK: "preview" }).cardanoNetwork).toBe("preview");
  });
});

describe("selectChainKind", () => {
  const env = (
    indexerUrl: string,
    blockfrostUrl: string,
    blockfrostProjectId: string,
  ) => ({
    indexerUrl,
    yaciAdminUrl: "",
    blockfrostUrl,
    blockfrostProjectId,
    cardanoNetwork: "preprod",
  });

  it("prefers Yaci when an indexer URL is set", () => {
    expect(selectChainKind(env("http://localhost:8080/api/v1/", "url", "project"))).toBe("yaci");
  });

  it("uses Blockfrost/Demeter when a URL and project id are set", () => {
    expect(selectChainKind(env("", "https://host", "project"))).toBe("blockfrost");
  });

  it("falls back to Koios when no Blockfrost URL is set", () => {
    expect(selectChainKind(env("", "", "project"))).toBe("koios");
  });

  it("falls back to Koios when no project id is set", () => {
    expect(selectChainKind(env("", "https://host", ""))).toBe("koios");
  });

  it("falls back to Koios when everything is blank", () => {
    expect(selectChainKind(env("", "", ""))).toBe("koios");
  });
});
