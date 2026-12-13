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

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

function finiteNumber(value: unknown): number | null {
  const number = typeof value === "string" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) ? number : null;
}

export async function createChain(env: ChainEnv): Promise<ChainContext> {
  const networkName = env.cardanoNetwork === "mainnet" ? "preprod" : (env.cardanoNetwork || "preprod");
  if (networkName !== "preview" && networkName !== "preprod") {
    throw new Error(`Unsupported network "${networkName}"; use preview or preprod`);
  }

  const provider = new KoiosProvider(networkName);
  // Route through corsproxy.io to bypass browser CORS restrictions on koios.rest
  const rawProvider = provider as unknown as { _axiosInstance?: { defaults?: { baseURL?: string } } };
  if (rawProvider._axiosInstance?.defaults) {
    rawProvider._axiosInstance.defaults.baseURL = `https://corsproxy.io/?${encodeURIComponent(`https://${networkName}.koios.rest/api/v1`)}`;
  }

  return {
    provider,
    network: networkName,
    label: `Koios ${networkName}`,
    explorerBase: EXPLORER_BASES[networkName],
  };
}
