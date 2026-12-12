import type { UTxO } from "@meshsdk/core";
import {
  entitlementLovelace,
  type AgreementParticipantState,
  type AgreementState,
  type RevoraContract,
  type RevoraSeedUtxo,
} from "@revora/off-chain";

export function participantIndexFor(
  state: AgreementState,
  paymentKeyHash: string,
): number | null {
  const index = state.participants.findIndex(
    (participant) => participant.paymentKeyHash === paymentKeyHash,
  );
  return index >= 0 ? index : null;
}

export function actionAvailability(input: {
  state: AgreementState;
  now: number;
  isCreator: boolean;
  participantIndex: number | null;
}): { fund: boolean; distribute: boolean; claim: boolean; cancel: boolean; sweep: boolean } {
  const { state, now, isCreator, participantIndex } = input;
  const active = state.phase === "Active";
  const beforeStart = now < state.claimStart;
  const insideWindow = now >= state.claimStart && now < state.claimExpiry;
  const afterExpiry = now >= state.claimExpiry;

  return {
    fund: active && isCreator && beforeStart,
    distribute: active && isCreator && insideWindow,
    claim: active && participantIndex !== null && insideWindow,
    cancel: active && isCreator && beforeStart,
    sweep: afterExpiry,
  };
}

export function outstandingRows(
  state: AgreementState,
): { index: number; participant: AgreementParticipantState; outstanding: bigint }[] {
  return state.participants.flatMap((participant, index) => {
    const outstanding =
      entitlementLovelace(state.deposited, participant.allocationBps) - participant.paid;
    return outstanding > 0n ? [{ index, participant, outstanding }] : [];
  });
}

const POLL_MS = 2_000;

export async function waitForAgreement(
  contract: RevoraContract,
  seed: RevoraSeedUtxo,
  timeoutMs = 60_000,
): Promise<UTxO> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const utxos = await contract.findAgreementUtxos(seed);
    if (utxos.length > 0) return utxos[0];
    await new Promise((resolve) =>
      setTimeout(resolve, Math.min(POLL_MS, Math.max(0, deadline - Date.now()))),
    );
  }

  throw new Error("Agreement was not indexed in time");
}
