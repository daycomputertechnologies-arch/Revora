export type ChainEnv = {
  indexerUrl: string;
  yaciAdminUrl: string;
  blockfrostProjectId: string;
  cardanoNetwork: string;
};

export type ChainKind = "yaci" | "blockfrost" | "missing";

export function readChainEnv(
  source: Record<string, string | undefined>,
): ChainEnv {
  const value = (key: string) => (source[key] ?? "").trim();
  const cardanoNetwork = value("CARDANO_NETWORK").toLowerCase();
  const blockfrostUrl = value("BLOCKFROST_URL");
  const blockfrostProjectId = value("BLOCKFROST_PROJECT_ID");

  return {
    indexerUrl: value("INDEXER_URL"),
    yaciAdminUrl: value("YACI_ADMIN_URL"),
    blockfrostProjectId: blockfrostUrl || blockfrostProjectId,
    cardanoNetwork: cardanoNetwork || "preview",
  };
}

export function selectChainKind(env: ChainEnv): ChainKind {
  if (env.indexerUrl) return "yaci";
  if (env.blockfrostProjectId) return "blockfrost";
  return "missing";
}

export function runtimeChainEnv(): ChainEnv {
  return readChainEnv(import.meta.env as Record<string, string | undefined>);
}
