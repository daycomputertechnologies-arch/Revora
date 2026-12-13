import {
  BlockfrostProvider,
  KoiosProvider,
  customNetwork,
  YaciProvider,
  type NetworkInput,
} from "@meshsdk/core";
import type { RevoraProvider } from "@revora/off-chain";
import type { ChainEnv } from "./config.js";

export type ChainContext = {
  provider: RevoraProvider;
  network: NetworkInput;
  label: string;
  explorerBase?: string;
};

const EXPLORER_BASES: Record<string, string | undefined> = {
  preview: "https://preview.cardanoscan.io/transaction/",
  preprod: "https://preprod.cardanoscan.io/transaction/",
};

export async function createChain(env: ChainEnv): Promise<ChainContext> {
  const networkName = env.cardanoNetwork === "mainnet" ? "preprod" : (env.cardanoNetwork || "preprod");
  if (networkName !== "preview" && networkName !== "preprod") {
    throw new Error(`Unsupported network "${networkName}"; use preview or preprod`);
  }

  // Use standard Blockfrost endpoint for preprod with user project id or public demo fallback
  const projectId = env.blockfrostProjectId || "preprodGkXN...MYAPIKEY";
  const provider = new BlockfrostProvider(projectId, 0);

  return {
    provider,
    network: networkName,
    label: `Blockfrost ${networkName}`,
    explorerBase: EXPLORER_BASES[networkName],
  };
}
