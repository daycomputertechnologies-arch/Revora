import { describe, expect, it } from "vitest";
import { readChainEnv, selectChainKind } from "./config.js";

describe("readChainEnv", () => {
  it("trims values and defaults the network to preprod", () => {
    expect(
      readChainEnv({
        INDEXER_URL: "  http://localhost:8080/api/v1/  ",
        YACI_ADMIN_URL: " http://localhost:10000 ",
        BLOCKFROST_URL: " https://cardano-preprod.blockfrost-m1.dmtr.host/api/v0 ",
        BLOCKFROST_PROJECT_ID: "  project  ",
        CHAIN_PROVIDER: " Demeter ",
      }),
    ).toEqual({
      indexerUrl: "http://localhost:8080/api/v1/",
      yaciAdminUrl: "http://localhost:10000",
      blockfrostUrl: "https://cardano-preprod.blockfrost-m1.dmtr.host/api/v0",
      blockfrostProjectId: "project",
      cardanoNetwork: "preprod",
      provider: "demeter",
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
    provider = "",
  ) => ({
    indexerUrl,
    yaciAdminUrl: "",
    blockfrostUrl,
    blockfrostProjectId,
    cardanoNetwork: "preprod",
    provider,
  });

  it("prefers Yaci when an indexer URL is set", () => {
    expect(
      selectChainKind(env("http://localhost:8080/api/v1/", "https://host", "project", "demeter")),
    ).toBe("yaci");
  });

  it("uses Demeter when opted in with URL and token", () => {
    expect(selectChainKind(env("", "https://host", "project", "demeter"))).toBe("blockfrost");
  });

  it("stays on Koios when provider flag is absent", () => {
    expect(selectChainKind(env("", "https://host", "project"))).toBe("koios");
  });

  it("stays on Koios when Demeter token is missing", () => {
    expect(selectChainKind(env("", "https://host", "", "demeter"))).toBe("koios");
  });

  it("defaults to Koios when everything is blank", () => {
    expect(selectChainKind(env("", "", ""))).toBe("koios");
  });
});
