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

  // Use KoiosProvider directly. Koios REST API supports browser requests out-of-the-box.
  const provider = new KoiosProvider(networkName);

  return {
    provider,
    network: networkName,
    label: `Koios ${networkName}`,
    explorerBase: EXPLORER_BASES[networkName],
  };
}
