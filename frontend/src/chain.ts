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

  // Koios blocks cross-origin browser requests (no access-control-allow-origin header).
  // Route through the same-origin /api/koios proxy so the browser never hits CORS.
  const provider = new KoiosProvider(networkName);
  const rawProvider = provider as unknown as {
    _axiosInstance?: { defaults?: { baseURL?: string } };
  };
  if (rawProvider._axiosInstance?.defaults) {
    rawProvider._axiosInstance.defaults.baseURL = `/api/koios/${networkName}`;
  }

  return {
    provider,
    network: networkName,
    label: `Koios ${networkName}`,
    explorerBase: EXPLORER_BASES[networkName],
  };
}
