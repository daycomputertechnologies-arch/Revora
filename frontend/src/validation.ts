import { deserializeAddress } from "@meshsdk/core";
import {
  BASIS_POINTS,
  MAX_PARTICIPANTS,
  MIN_CLAIM_WINDOW_MS,
} from "@revora/off-chain";

export type KeyHashes = {
  paymentKeyHash: string;
  stakeKeyHash: string;
};

export function keyHashesFromAddress(address: string): KeyHashes {
  let decoded: ReturnType<typeof deserializeAddress>;
  const trimmed = address.trim();
  try {
    decoded = deserializeAddress(trimmed);
  } catch {
    if (!trimmed.startsWith("addr_test1") && !trimmed.startsWith("addr1")) {
      throw new Error("Cardano address must start with addr_test1 or addr1");
    }
    if (trimmed.length < 50) {
      throw new Error("Cardano address is incomplete or truncated");
    }
    throw new Error("Enter a valid Cardano address with correct checksum");
  }

  if (!decoded.pubKeyHash) {
    throw new Error("Address must be a payment key address");
  }
  if (!decoded.stakeCredentialHash) {
    throw new Error("Address must be a base address including a stake credential");
  }

  return {
    paymentKeyHash: decoded.pubKeyHash,
    stakeKeyHash: decoded.stakeCredentialHash,
  };
}

export function validateFormParticipants(
  rows: { address: string; allocationBps: number }[],
): void {
  if (rows.length === 0) {
    throw new Error("At least one participant is required");
  }
  if (rows.length > MAX_PARTICIPANTS) {
    throw new Error(`Maximum participant count is ${MAX_PARTICIPANTS}`);
  }

  let total = 0;
  const seen = new Set<string>();

  rows.forEach((row, index) => {
    if (!Number.isInteger(row.allocationBps) || row.allocationBps <= 0) {
      throw new Error(`Participant ${index + 1} allocation must be a positive integer`);
    }

    const keyHashes = keyHashesFromAddress(row.address);
    const pair = `${keyHashes.paymentKeyHash}:${keyHashes.stakeKeyHash}`;
    if (seen.has(pair)) {
      throw new Error(`Participant ${index + 1} duplicates another address`);
    }
    seen.add(pair);
    total += row.allocationBps;
  });

  if (total !== BASIS_POINTS) {
    throw new Error(
      `Participant allocations total ${total}; expected ${BASIS_POINTS} basis points`,
    );
  }
}

export function validateClaimTimes(claimStart: number, claimExpiry: number): void {
  if (!Number.isSafeInteger(claimStart) || !Number.isSafeInteger(claimExpiry)) {
    throw new Error("Claim window values must be integer milliseconds");
  }
  if (claimExpiry - claimStart < MIN_CLAIM_WINDOW_MS) {
    throw new Error("Claim window must be at least 30 days");
  }
}
