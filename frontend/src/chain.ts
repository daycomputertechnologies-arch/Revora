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

  // Use a public serverless CORS proxy worker or api endpoint if needed,
  // or use Koios directly with api.allorigins.win or thingproxy
  const provider = new KoiosProvider(networkName);
  const rawProvider = provider as unknown as { _axiosInstance?: { defaults?: { baseURL?: string } } };
  if (rawProvider._axiosInstance?.defaults) {
    rawProvider._axiosInstance.defaults.baseURL = `https://api.allorigins.win/raw?url=${encodeURIComponent(`https://${networkName}.koios.rest/api/v1`)}`;
  }

  return {
    provider,
    network: networkName,
    label: `Koios ${networkName}`,
    explorerBase: EXPLORER_BASES[networkName],
  };
}
