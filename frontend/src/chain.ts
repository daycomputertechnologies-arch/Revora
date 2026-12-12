import {
  BlockfrostProvider,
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
  if (env.indexerUrl) {
    const provider = new YaciProvider(env.indexerUrl, env.yaciAdminUrl || undefined);
    const genesis = await provider.get("genesis").catch(() => null);
    const latest = await provider.get("blocks/latest");
    const genesisRecord = asRecord(genesis);
    const latestRecord = asRecord(latest);

    const latestSlot = finiteNumber(latestRecord.slot);
    const latestTime = finiteNumber(latestRecord.time);
    if (latestSlot === null || latestTime === null) {
      throw new Error("Yaci devnet latest block has no slot or time");
    }

    const slotLengthSeconds = finiteNumber(genesisRecord.slot_length) ?? 1;
    const epochLength = finiteNumber(genesisRecord.epoch_length) ?? 600;
    const magic = finiteNumber(genesisRecord.network_magic) ?? 42;
    const systemStartSeconds = finiteNumber(genesisRecord.system_start);
    const systemStart =
      systemStartSeconds !== null
        ? new Date(systemStartSeconds * 1000)
        : new Date((latestTime - latestSlot * slotLengthSeconds) * 1000);

    const network = customNetwork({
      name: "Yaci Devnet",
      networkId: 0,
      magic,
      systemStart,
      slotLengthMs: slotLengthSeconds * 1000,
      epochLength,
    });

    return {
      provider,
      network,
      label: "Yaci devnet",
    };
  }

  if (env.blockfrostProjectId) {
    const networkName = env.cardanoNetwork;
    if (networkName === "mainnet") {
      throw new Error("Mainnet writes are disabled in this build");
    }
    if (networkName !== "preview" && networkName !== "preprod") {
      throw new Error(
        `Unsupported Cardano network "${networkName}"; use preview or preprod`,
      );
    }

    const provider = new BlockfrostProvider(env.blockfrostProjectId, 0);
    return {
      provider,
      network: networkName,
      label: `Blockfrost ${networkName}`,
      explorerBase: EXPLORER_BASES[networkName],
    };
  }

  throw new Error(
    "No chain provider configured. Set INDEXER_URL for a local devnet or BLOCKFROST_PROJECT_ID for a public network.",
  );
}
