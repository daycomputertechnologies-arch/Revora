export type ChainEnv = {
  indexerUrl: string;
  yaciAdminUrl: string;
  blockfrostUrl: string;
  blockfrostProjectId: string;
  cardanoNetwork: string;
  provider: string;
};

export type ChainKind = "yaci" | "blockfrost" | "koios" | "missing";

export function readChainEnv(
  source: Record<string, string | undefined>,
): ChainEnv {
  const value = (key: string) => (source[key] ?? "").trim();
  const cardanoNetwork = value("CARDANO_NETWORK").toLowerCase();

  return {
    indexerUrl: value("INDEXER_URL"),
    yaciAdminUrl: value("YACI_ADMIN_URL"),
    blockfrostUrl: value("BLOCKFROST_URL"),
    blockfrostProjectId: value("BLOCKFROST_PROJECT_ID"),
    cardanoNetwork: cardanoNetwork || "preprod",
    provider: value("CHAIN_PROVIDER").toLowerCase(),
  };
}

export function selectChainKind(env: ChainEnv): ChainKind {
  if (env.indexerUrl) return "yaci";
  // Demeter / Blockfrost-compatible endpoint: opt-in via CHAIN_PROVIDER=demeter
  // so the CORS-safe Koios proxy stays the safe default.
  if (
    env.provider === "demeter" &&
    env.blockfrostUrl &&
    env.blockfrostProjectId
  ) {
    return "blockfrost";
  }
  // Koios is served through the same-origin /api/koios proxy and needs no token.
  return "koios";
}

export function runtimeChainEnv(): ChainEnv {
  return readChainEnv(import.meta.env as Record<string, string | undefined>);
}
