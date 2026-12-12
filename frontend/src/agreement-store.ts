import type { RevoraSeedUtxo } from "@revora/off-chain";

export type AgreementTerminal = {
  action: "cancelled" | "swept";
  txHash: string;
  at: number;
};

export type SavedAgreement = {
  seed: RevoraSeedUtxo;
  policyId: string;
  address: string;
  createdAt: number;
  terminal?: AgreementTerminal;
};

const STORAGE_KEY = "revora.agreements.v1";

export function agreementKey(seed: RevoraSeedUtxo): string {
  return `${seed.txHash}#${seed.outputIndex}`;
}

function isSavedAgreement(value: unknown): value is SavedAgreement {
  if (value === null || typeof value !== "object") return false;
  const candidate = value as Partial<SavedAgreement>;
  return (
    typeof candidate.seed?.txHash === "string" &&
    typeof candidate.seed.outputIndex === "number" &&
    typeof candidate.policyId === "string" &&
    typeof candidate.address === "string" &&
    typeof candidate.createdAt === "number"
  );
}

export function loadAgreements(storage: Storage): SavedAgreement[] {
  const raw = storage.getItem(STORAGE_KEY);
  if (!raw) return [];

  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isSavedAgreement) : [];
  } catch {
    return [];
  }
}

function persist(storage: Storage, agreements: SavedAgreement[]): void {
  storage.setItem(STORAGE_KEY, JSON.stringify(agreements));
}

export function saveAgreement(storage: Storage, agreement: SavedAgreement): void {
  const agreements = loadAgreements(storage);
  const key = agreementKey(agreement.seed);
  const index = agreements.findIndex((item) => agreementKey(item.seed) === key);
  if (index >= 0) {
    agreements[index] = agreement;
  } else {
    agreements.push(agreement);
  }
  persist(storage, agreements);
}

export function markTerminal(
  storage: Storage,
  seed: RevoraSeedUtxo,
  terminal: AgreementTerminal,
): void {
  const agreements = loadAgreements(storage);
  const key = agreementKey(seed);
  const index = agreements.findIndex((item) => agreementKey(item.seed) === key);
  if (index < 0) return;
  agreements[index] = { ...agreements[index], terminal };
  persist(storage, agreements);
}

export function removeAgreement(storage: Storage, seed: RevoraSeedUtxo): void {
  const key = agreementKey(seed);
  persist(
    storage,
    loadAgreements(storage).filter((item) => agreementKey(item.seed) !== key),
  );
}
