import type { BrowserWallet, BuiltTx } from "@meshsdk/core";
import { toRevoraSubmitError } from "@revora/off-chain";

export type SubmitPhase =
  | "building"
  | "awaiting-signature"
  | "submitted"
  | "confirmed"
  | "failed";

export type SubmitUpdate = {
  phase: SubmitPhase;
  txHash?: string;
  error?: { code: string; message: string };
};

export async function submitWithStatus(
  built: BuiltTx,
  wallet: BrowserWallet,
  onUpdate: (update: SubmitUpdate) => void,
  options: { timeoutMs?: number; pollMs?: number } = {},
): Promise<{ txHash: string; confirmed: boolean }> {
  const txHash = built.txHash;

  try {
    onUpdate({ phase: "awaiting-signature", txHash });
    await built.sign({ signers: wallet as never });
    onUpdate({ phase: "submitted", txHash });
    await built.submit();
    await built.awaitInclusion({
      timeoutMs: options.timeoutMs,
      pollMs: options.pollMs,
    });
    onUpdate({ phase: "confirmed", txHash });
    return { txHash, confirmed: true };
  } catch (error) {
    const normalized = toRevoraSubmitError(error, txHash);
    onUpdate({
      phase: "failed",
      txHash,
      error: { code: normalized.code, message: normalized.message },
    });
    return { txHash, confirmed: false };
  }
}
