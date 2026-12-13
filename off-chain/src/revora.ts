import {
  applyParamsToScript,
  builtinByteString,
  deserializeDatum,
  guard,
  mConStr0,
  mConStr1,
  mConStr2,
  mConStr3,
  mConStr,
  mint,
  output,
  outputReference,
  ProviderError,
  pubKeyAddress,
  resolveScriptHash,
  serializeAddressObj,
  spend,
  TxBuildError,
  TxBuilder,
  TxConfirmTimeoutError,
  TxPlanError,
  TxWallet,
  validity,
  type BuiltTx,
  type Data,
  type IFetcher,
  type ISubmitter,
  type NetworkInput,
  type TxInclusion,
  type UTxO,
} from "@meshsdk/core";

import { bundledBlueprint, findValidator, type Blueprint } from "./contract.js";

export const REVORA_ASSET_NAME_HEX = "5245564f52415f41475245454d454e54";
export const REVORA_ASSET_NAME = "REVORA_AGREEMENT";
export const REVORA_LANGUAGE_VERSION = "V3" as const;
export const BASIS_POINTS = 10_000;
export const MAX_PARTICIPANTS = 20;
export const MIN_CLAIM_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
export const MIN_PARTICIPANT_LOVELACE = 2_000_000n;
export const MIN_STATE_LOVELACE = 2_000_000n;

const MAX_TX_VALIDITY_MS = 2 * 60 * 1000;

type AgreementWindow = { from: number; until: number };

function claimWindowValidity(state: AgreementState): AgreementWindow {
  const now = Date.now();
  const from = Math.max(state.claimStart, now);
  const until = Math.min(
    state.claimExpiry - 1,
    from + MAX_TX_VALIDITY_MS,
  );
  if (until < from) {
    throw new Error("Agreement claim window has expired");
  }
  return { from, until };
}

export type RevoraParticipantInput = {
  paymentKeyHash: string;
  stakeKeyHash: string;
  allocationBps: number;
};

export type RevoraAgreementInput = {
  creatorPaymentKeyHash: string;
  creatorStakeKeyHash: string;
  participants: RevoraParticipantInput[];
  claimStart: number;
  claimExpiry: number;
  reserve: bigint;
  metadataHash?: string;
};

export type RevoraProvider = IFetcher & ISubmitter;

export type RevoraScripts = {
  mintScript: string;
  spendScript: string;
  policyId: string;
  agreementAddress: string;
  unit: string;
};

export type RevoraSeedUtxo = {
  txHash: string;
  outputIndex: number;
};

export type AgreementPhase = "Active" | "Completed";

export type AgreementParticipantState = {
  paymentKeyHash: string;
  stakeKeyHash: string;
  allocationBps: number;
  paid: bigint;
};

export type AgreementState = {
  agreementNftPolicy: string;
  agreementNftName: string;
  creatorPaymentKeyHash: string;
  creatorStakeKeyHash: string;
  participants: AgreementParticipantState[];
  phase: AgreementPhase;
  claimStart: number;
  claimExpiry: number;
  deposited: bigint;
  reserve: bigint;
  metadataHash?: string;
};

/**
 * The JSON shape `deserializeDatum` produces for the Data the agreement uses:
 * constructors (including `Option` and `AgreementPhase`), lists, integers and
 * byte strings. Kept minimal on purpose; anything else is a decoding error.
 */
export type PlutusJsonNode =
  | { constructor: number; fields: PlutusJsonNode[] }
  | { list: PlutusJsonNode[] }
  | { int: bigint | number }
  | { bytes: string };

export type RevoraCreateResult = {
  built: BuiltTx;
  seedUtxo: RevoraSeedUtxo;
  scripts: RevoraScripts;
};

export function getRevoraValidators(blueprint: Blueprint) {
  return {
    mint: findValidator(blueprint, "agreement_mint.mint"),
    spend: findValidator(blueprint, "agreement.spend"),
  };
}

export function validateAgreementInput(input: RevoraAgreementInput): void {
  if (input.participants.length === 0) {
    throw new Error("At least one participant is required");
  }
  if (input.participants.length > MAX_PARTICIPANTS) {
    throw new Error(`Maximum participant count is ${MAX_PARTICIPANTS}`);
  }

  const total = input.participants.reduce(
    (sum, participant) => sum + participant.allocationBps,
    0,
  );
  if (total !== BASIS_POINTS) {
    throw new Error("Participant allocations must total exactly 10,000 basis points");
  }
  if (
    input.participants.some(
      (participant) =>
        !Number.isInteger(participant.allocationBps) ||
        participant.allocationBps <= 0,
    )
  ) {
    throw new Error("Each participant allocation must be a positive integer");
  }

  const addressPairs = new Set(
    input.participants.map(
      (participant) =>
        `${participant.paymentKeyHash}:${participant.stakeKeyHash}`,
    ),
  );
  if (addressPairs.size !== input.participants.length) {
    throw new Error("Participant address pairs must be unique");
  }

  if (!Number.isSafeInteger(input.claimStart) || !Number.isSafeInteger(input.claimExpiry)) {
    throw new Error("Claim window values must be integer milliseconds");
  }
  if (input.claimExpiry - input.claimStart < MIN_CLAIM_WINDOW_MS) {
    throw new Error("Claim window must be at least 30 days");
  }
  if (input.reserve < 0n) {
    throw new Error("Reserve cannot be negative");
  }
  if (input.reserve < MIN_STATE_LOVELACE) {
    throw new Error(
      `Creation requires a reserve of at least ${MIN_STATE_LOVELACE} lovelace until initial deposits are supported`,
    );
  }
}

export function uniqueParticipantIndices(
  participantCount: number,
  indices: number[],
): number[] {
  if (indices.length === 0) {
    throw new Error("At least one participant index is required");
  }
  for (const index of indices) {
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= participantCount
    ) {
      throw new Error(`Participant index ${index} is out of range`);
    }
  }
  return [...new Set(indices)];
}

export function entitlementLovelace(
  deposited: bigint,
  allocationBps: number,
): bigint {
  return (deposited * BigInt(allocationBps)) / BigInt(BASIS_POINTS);
}

function asConstr(node: PlutusJsonNode): {
  constructor: number;
  fields: PlutusJsonNode[];
} {
  if ("constructor" in node && "fields" in node && Array.isArray(node.fields)) {
    return { constructor: node.constructor, fields: node.fields };
  }
  throw new Error("Expected a constructor node");
}

function asList(node: PlutusJsonNode): PlutusJsonNode[] {
  if ("list" in node && Array.isArray(node.list)) {
    return node.list;
  }
  throw new Error("Expected a list node");
}

function asBytes(node: PlutusJsonNode): string {
  if ("bytes" in node && typeof node.bytes === "string") {
    return node.bytes;
  }
  throw new Error("Expected a byte string node");
}

function asInt(node: PlutusJsonNode): bigint {
  if ("int" in node) {
    return BigInt(node.int);
  }
  throw new Error("Expected an integer node");
}

/** Decode a datum JSON tree into a typed agreement state. */
export function agreementStateFromJson(node: PlutusJsonNode): AgreementState {
  const fields = asConstr(node).fields;
  const participantNodes = asList(fields[4]);
  const phase = asConstr(fields[5]);
  const metadata = asConstr(fields[10]);

  return {
    agreementNftPolicy: asBytes(fields[0]),
    agreementNftName: asBytes(fields[1]),
    creatorPaymentKeyHash: asBytes(fields[2]),
    creatorStakeKeyHash: asBytes(fields[3]),
    participants: participantNodes.map((participantNode) => {
      const participant = asConstr(participantNode).fields;
      return {
        paymentKeyHash: asBytes(participant[0]),
        stakeKeyHash: asBytes(participant[1]),
        allocationBps: Number(asInt(participant[2])),
        paid: asInt(participant[3]),
      };
    }),
    phase: Number(phase.constructor) === 0 ? "Active" : "Completed",
    claimStart: Number(asInt(fields[6])),
    claimExpiry: Number(asInt(fields[7])),
    deposited: asInt(fields[8]),
    reserve: asInt(fields[9]),
    metadataHash:
      Number(metadata.constructor) === 0 ? asBytes(metadata.fields[0]) : undefined,
  };
}

/** Decode the inline datum CBOR of an agreement UTxO into a typed state. */
export function decodeAgreementState(plutusData: string): AgreementState {
  return agreementStateFromJson(deserializeDatum<PlutusJsonNode>(plutusData));
}

/** Encode a typed agreement state back into Plutus Data. */
export function encodeAgreementState(state: AgreementState): Data {
  return mConStr0([
    state.agreementNftPolicy,
    state.agreementNftName,
    state.creatorPaymentKeyHash,
    state.creatorStakeKeyHash,
    state.participants.map((participant) =>
      mConStr0([
        participant.paymentKeyHash,
        participant.stakeKeyHash,
        participant.allocationBps,
        participant.paid,
      ]),
    ),
    state.phase === "Active" ? mConStr0([]) : mConStr1([]),
    state.claimStart,
    state.claimExpiry,
    state.deposited,
    state.reserve,
    state.metadataHash ? mConStr0([state.metadataHash]) : mConStr1([]),
  ]);
}

/**
 * Lovelace the state output must hold to satisfy the on-chain accounting
 * identity: `reserve + sum(outstanding) + residual`.
 */
export function agreementStateValue(state: AgreementState): bigint {
  const totalPaid = state.participants.reduce(
    (sum, participant) => sum + participant.paid,
    0n,
  );
  return state.reserve + state.deposited - totalPaid;
}

/** What a participant is still owed, given the accumulated deposits. */
export function outstandingFor(
  state: AgreementState,
  participant: AgreementParticipantState,
): bigint {
  return entitlementLovelace(state.deposited, participant.allocationBps) - participant.paid;
}


export function participantDatum(participant: RevoraParticipantInput) {
  return mConStr0([
    participant.paymentKeyHash,
    participant.stakeKeyHash,
    participant.allocationBps,
    0,
  ]);
}

export function agreementDatum(input: RevoraAgreementInput, policyId: string) {
  validateAgreementInput(input);
  return mConStr0([
    policyId,
    REVORA_ASSET_NAME_HEX,
    input.creatorPaymentKeyHash,
    input.creatorStakeKeyHash,
    input.participants.map(participantDatum),
    mConStr0([]),
    input.claimStart,
    input.claimExpiry,
    0,
    input.reserve,
    input.metadataHash
      ? mConStr0([input.metadataHash])
      : mConStr1([]),
  ]);
}

export function fundRedeemerData() {
  return mConStr0([]);
}

export function distributeRedeemerData(indices: number[]) {
  return mConStr1([indices]);
}

export function claimRedeemerData(index: number) {
  return mConStr2([index]);
}

export function cancelRedeemerData() {
  return mConStr3([]);
}

export function sweepRedeemerData() {
  return mConStr(4, []);
}

export type RevoraSubmitFailureCode =
  | "sign-declined"
  | "signer-failed"
  | "missing-signature"
  | "invalid-witness"
  | "not-yet-valid"
  | "rejected"
  | "submit-unknown"
  | "confirmation-timeout"
  | "confirmation-unavailable"
  | "script-failed"
  | "expired"
  | "aborted"
  | "build-error"
  | "provider"
  | "unknown";

/** A submission failure normalized across MeshJS error classes. */
export class RevoraSubmitError extends Error {
  readonly code: RevoraSubmitFailureCode;
  readonly retryable: boolean;
  readonly txHash?: string;

  constructor(
    code: RevoraSubmitFailureCode,
    message: string,
    options: { retryable?: boolean; txHash?: string; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = "RevoraSubmitError";
    this.code = code;
    this.retryable = options.retryable ?? false;
    this.txHash = options.txHash;
  }
}

export function classifySubmitError(error: unknown): RevoraSubmitFailureCode {
  if (TxConfirmTimeoutError.is(error)) return "confirmation-timeout";
  if (ProviderError.is(error)) {
    switch (error.kind) {
      case "rejected":
        return "rejected";
      case "unavailable":
      case "rateLimited":
      case "unauthorized":
      case "invalidRequest":
      case "notFound":
      case "unsupported":
        return "provider";
    }
    return "provider";
  }
  if (TxBuildError.is(error)) {
    return error.code === "ABORTED" ? "aborted" : "build-error";
  }
  if (TxPlanError.is(error)) {
    switch (error.code) {
      case "SIGN_DECLINED":
        return "sign-declined";
      case "SIGNER_FAILED":
        return "signer-failed";
      case "MISSING_SIGNATURES":
        return "missing-signature";
      case "INVALID_WITNESS":
        return "invalid-witness";
      case "NOT_YET_VALID":
        return "not-yet-valid";
      case "SUBMIT_FAILED":
        return "submit-unknown";
      case "REJECTED":
        return "rejected";
      case "CONFIRM_TIMEOUT":
        return "confirmation-timeout";
      case "SCRIPT_FAILED":
        return "script-failed";
      case "EXPIRED":
        return "expired";
      case "CANNOT_OBSERVE":
        return "confirmation-unavailable";
      default:
        return "unknown";
    }
  }
  return "unknown";
}

const RETRYABLE_SUBMIT_FAILURES: ReadonlySet<RevoraSubmitFailureCode> = new Set([
  "not-yet-valid",
  "submit-unknown",
  "confirmation-timeout",
  "aborted",
]);

export function toRevoraSubmitError(
  error: unknown,
  txHash?: string,
): RevoraSubmitError {
  if (error instanceof RevoraSubmitError) return error;
  const code = classifySubmitError(error);
  const message =
    error instanceof Error ? error.message : "Unknown transaction error";
  return new RevoraSubmitError(code, message, {
    retryable: RETRYABLE_SUBMIT_FAILURES.has(code),
    txHash,
    cause: error,
  });
}

export type RevoraSubmitOptions = {
  /** Explicit signer; the transaction's payer signs when omitted. */
  wallet?: TxWallet;
  /** Wait for the transaction to appear in a block. Defaults to `true`. */
  waitForConfirmation?: boolean;
  timeoutMs?: number;
  pollMs?: number;
  signal?: AbortSignal;
};

export type RevoraSubmitResult = {
  txHash: string;
  submitted: true;
  /** True only when the transaction was observed in a block. */
  confirmed: boolean;
  inclusion?: TxInclusion;
  /** Set when confirmation was requested but the provider cannot observe. */
  confirmationUnavailable?: boolean;
};

/**
 * Sign, submit and optionally wait for inclusion of a built REVORA
 * transaction. Distinguishes signing, submission and confirmation, and throws
 * `RevoraSubmitError` with a normalized `code` on failure.
 */
export async function submitAgreementTx(
  built: BuiltTx,
  options: RevoraSubmitOptions = {},
): Promise<RevoraSubmitResult> {
  const txHash = built.txHash;
  type SignerInput = NonNullable<
    Parameters<BuiltTx["sign"]>[0]
  >["signers"];
  try {
    if (options.wallet) {
      await built.sign({
        signers: options.wallet as unknown as SignerInput,
        signal: options.signal,
      });
    } else {
      await built.sign({ signal: options.signal });
    }
    await built.submit({ signal: options.signal });
  } catch (error) {
    throw toRevoraSubmitError(error, txHash);
  }

  if (options.waitForConfirmation === false) {
    return { txHash, submitted: true, confirmed: false };
  }

  try {
    const inclusion = await built.awaitInclusion({
      timeoutMs: options.timeoutMs,
      pollMs: options.pollMs,
      signal: options.signal,
    });
    return { txHash, submitted: true, confirmed: true, inclusion };
  } catch (error) {
    const normalized = toRevoraSubmitError(error, txHash);
    if (normalized.code === "confirmation-unavailable") {
      return {
        txHash,
        submitted: true,
        confirmed: false,
        confirmationUnavailable: true,
      };
    }
    throw normalized;
  }
}

export class RevoraContract {
  private readonly builder: TxBuilder;
  private readonly provider: RevoraProvider;
  private readonly networkId: number;
  private readonly mintCompiledCode: string;
  private readonly spendCompiledCode: string;

  constructor(input: {
    network: NetworkInput;
    provider: RevoraProvider;
    wallet: TxWallet;
  }) {
    if (bundledBlueprint === null) {
      throw new Error("No blueprint bundled. Build the on-chain component first.");
    }
    this.builder = new TxBuilder({
      network: input.network,
      provider: input.provider,
    });
    this.provider = input.provider;
    this.networkId =
      typeof input.network === "object"
        ? input.network.networkId
        : input.network === "mainnet"
          ? 1
          : 0;
    const validators = getRevoraValidators(bundledBlueprint);
    this.mintCompiledCode = validators.mint;
    this.spendCompiledCode = validators.spend;
  }

  private mintScript(
    seedUtxo: RevoraSeedUtxo,
    spendScriptHash: string,
  ): string {
    return applyParamsToScript(
      this.mintCompiledCode,
      [
        outputReference(seedUtxo.txHash, seedUtxo.outputIndex),
        builtinByteString(REVORA_ASSET_NAME_HEX),
        builtinByteString(spendScriptHash),
      ],
      "JSON",
    );
  }

  getScripts(seedUtxo: RevoraSeedUtxo): RevoraScripts {
    const spendScript = applyParamsToScript(
      this.spendCompiledCode,
      [
        outputReference(seedUtxo.txHash, seedUtxo.outputIndex),
        builtinByteString(REVORA_ASSET_NAME_HEX),
      ],
      "JSON",
    );
    const spendScriptHash = resolveScriptHash(
      spendScript,
      REVORA_LANGUAGE_VERSION,
    );
    const mintScript = this.mintScript(seedUtxo, spendScriptHash);
    const policyId = resolveScriptHash(mintScript, REVORA_LANGUAGE_VERSION);
    const agreementAddress = this.builder.scriptAddress({
      code: spendScript,
      version: REVORA_LANGUAGE_VERSION,
    });
    return {
      mintScript,
      spendScript,
      policyId,
      agreementAddress,
      unit: policyId + REVORA_ASSET_NAME_HEX,
    };
  }

  fundRedeemer = () => ({ data: fundRedeemerData() });
  distributeRedeemer = (indices: number[]) => ({
    data: distributeRedeemerData(indices),
  });
  claimRedeemer = (index: number) => ({ data: claimRedeemerData(index) });
  cancelRedeemer = () => ({ data: cancelRedeemerData() });
  sweepRedeemer = () => ({ data: sweepRedeemerData() });

  submit = (
    built: BuiltTx,
    options?: RevoraSubmitOptions,
  ): Promise<RevoraSubmitResult> => submitAgreementTx(built, options);

  private addressFor(paymentKeyHash: string, stakeKeyHash: string): string {
    return serializeAddressObj(
      pubKeyAddress(paymentKeyHash, stakeKeyHash),
      this.networkId,
    );
  }

  private static lovelaceOf(utxo: UTxO): bigint {
    const asset = utxo.output.amount.find((item) => item.unit === "lovelace");
    return asset ? BigInt(asset.quantity) : 0n;
  }

  private stateFromUtxo(utxo: UTxO): AgreementState {
    if (utxo.output.plutusData === undefined) {
      throw new Error("Agreement UTxO has no inline datum");
    }
    return decodeAgreementState(utxo.output.plutusData);
  }

  private assertCanonicalNft(
    scripts: RevoraScripts,
    state: AgreementState,
  ): void {
    if (scripts.policyId !== state.agreementNftPolicy) {
      throw new Error(
        "Agreement datum policy id does not match the seed-derived policy; wrong seed UTxO",
      );
    }
    if (state.agreementNftName !== REVORA_ASSET_NAME_HEX) {
      throw new Error("Agreement datum asset name is not the REVORA agreement NFT");
    }
  }

  /** The agreement state UTxOs found at the script address for a seed. */
  findAgreementUtxos = async (seedUtxo: RevoraSeedUtxo): Promise<UTxO[]> => {
    const scripts = this.getScripts(seedUtxo);
    return this.provider.fetchAddressUTxOs(scripts.agreementAddress, scripts.unit);
  };

  fundAgreement = async (
    wallet: TxWallet,
    seedUtxo: RevoraSeedUtxo,
    agreementUtxo: UTxO,
    addLovelace: bigint,
  ): Promise<BuiltTx> => {
    if (addLovelace <= 0n) {
      throw new Error("Funding amount must be positive");
    }
    const scripts = this.getScripts(seedUtxo);
    const state = this.stateFromUtxo(agreementUtxo);
    this.assertCanonicalNft(scripts, state);
    if (state.phase !== "Active") {
      throw new Error("Agreement is not active");
    }
    if (Date.now() >= state.claimStart) {
      throw new Error("Agreement claim window has started; funding is closed");
    }

    const inputLovelace = RevoraContract.lovelaceOf(agreementUtxo);
    const nextState: AgreementState = {
      ...state,
      deposited: state.deposited + addLovelace,
    };
    const until = Math.min(
      state.claimStart - 1,
      Date.now() + MAX_TX_VALIDITY_MS,
    );

    return this.builder.build(
      [
        spend.plutus({
          utxo: agreementUtxo,
          script: { code: scripts.spendScript, version: REVORA_LANGUAGE_VERSION },
          redeemer: this.fundRedeemer(),
          label: "agreement",
        }),
        guard.pubKey({
          keyHash: state.creatorPaymentKeyHash,
          label: "creatorSigner",
        }),
        output({
          address: scripts.agreementAddress,
          value: { lovelace: inputLovelace + addLovelace, [scripts.unit]: 1n },
          datum: { type: "inline", data: encodeAgreementState(nextState) },
          label: "agreementNext",
        }),
        validity({ until }),
      ],
      { payer: wallet },
    );
  };

  distributeAgreement = async (
    wallet: TxWallet,
    seedUtxo: RevoraSeedUtxo,
    agreementUtxo: UTxO,
    indices: number[],
  ): Promise<BuiltTx> => {
    const prepared = this.preparePayments(seedUtxo, agreementUtxo, indices);
    const { scripts, state, nextState, payments } = prepared;

    const inputLovelace = RevoraContract.lovelaceOf(agreementUtxo);
    return this.builder.build(
      [
        spend.plutus({
          utxo: agreementUtxo,
          script: { code: scripts.spendScript, version: REVORA_LANGUAGE_VERSION },
          redeemer: this.distributeRedeemer(prepared.uniqueIndices),
          label: "agreement",
        }),
        guard.pubKey({
          keyHash: state.creatorPaymentKeyHash,
          label: "creatorSigner",
        }),
        output({
          address: scripts.agreementAddress,
          value: { lovelace: inputLovelace - payments, [scripts.unit]: 1n },
          datum: { type: "inline", data: encodeAgreementState(nextState) },
          label: "agreementNext",
        }),
        ...prepared.participantOutputs,
        validity(claimWindowValidity(state)),
      ],
      { payer: wallet },
    );
  };

  claimAgreement = async (
    wallet: TxWallet,
    seedUtxo: RevoraSeedUtxo,
    agreementUtxo: UTxO,
    index: number,
  ): Promise<BuiltTx> => {
    const prepared = this.preparePayments(seedUtxo, agreementUtxo, [index]);
    const { scripts, state, nextState, payments } = prepared;

    const inputLovelace = RevoraContract.lovelaceOf(agreementUtxo);
    return this.builder.build(
      [
        spend.plutus({
          utxo: agreementUtxo,
          script: { code: scripts.spendScript, version: REVORA_LANGUAGE_VERSION },
          redeemer: this.claimRedeemer(index),
          label: "agreement",
        }),
        guard.pubKey({
          keyHash: state.participants[index].paymentKeyHash,
          label: "participantSigner",
        }),
        output({
          address: scripts.agreementAddress,
          value: { lovelace: inputLovelace - payments, [scripts.unit]: 1n },
          datum: { type: "inline", data: encodeAgreementState(nextState) },
          label: "agreementNext",
        }),
        ...prepared.participantOutputs,
        validity(claimWindowValidity(state)),
      ],
      { payer: wallet },
    );
  };

  cancelAgreement = async (
    wallet: TxWallet,
    seedUtxo: RevoraSeedUtxo,
    agreementUtxo: UTxO,
  ): Promise<BuiltTx> => {
    const scripts = this.getScripts(seedUtxo);
    const state = this.stateFromUtxo(agreementUtxo);
    this.assertCanonicalNft(scripts, state);
    if (state.phase !== "Active") {
      throw new Error("Agreement is not active");
    }

    const inputLovelace = RevoraContract.lovelaceOf(agreementUtxo);
    const now = Date.now();
    if (now >= state.claimStart) {
      throw new Error(
        "Agreement claim window has started; cancellation is no longer available",
      );
    }
    const until = Math.min(state.claimStart - 1, now + MAX_TX_VALIDITY_MS);
    return this.builder.build(
      [
        spend.plutus({
          utxo: agreementUtxo,
          script: { code: scripts.spendScript, version: REVORA_LANGUAGE_VERSION },
          redeemer: this.cancelRedeemer(),
          label: "agreement",
        }),
        guard.pubKey({
          keyHash: state.creatorPaymentKeyHash,
          label: "creatorSigner",
        }),
        mint.plutus({
          script: { code: scripts.mintScript, version: REVORA_LANGUAGE_VERSION },
          redeemer: { data: mConStr1([]) },
          assets: { [REVORA_ASSET_NAME_HEX]: -1n },
          label: "agreementBurn",
        }),
        output({
          address: this.addressFor(
            state.creatorPaymentKeyHash,
            state.creatorStakeKeyHash,
          ),
          value: { lovelace: inputLovelace },
          label: "creatorRefund",
        }),
        validity({ until }),
      ],
      { payer: wallet },
    );
  };

  sweepAgreement = async (
    wallet: TxWallet,
    seedUtxo: RevoraSeedUtxo,
    agreementUtxo: UTxO,
  ): Promise<BuiltTx> => {
    const scripts = this.getScripts(seedUtxo);
    const state = this.stateFromUtxo(agreementUtxo);
    this.assertCanonicalNft(scripts, state);

    const stateValue = agreementStateValue(state);
    return this.builder.build(
      [
        spend.plutus({
          utxo: agreementUtxo,
          script: { code: scripts.spendScript, version: REVORA_LANGUAGE_VERSION },
          redeemer: this.sweepRedeemer(),
          label: "agreement",
        }),
        mint.plutus({
          script: { code: scripts.mintScript, version: REVORA_LANGUAGE_VERSION },
          redeemer: { data: mConStr1([]) },
          assets: { [REVORA_ASSET_NAME_HEX]: -1n },
          label: "agreementBurn",
        }),
        output({
          address: this.addressFor(
            state.creatorPaymentKeyHash,
            state.creatorStakeKeyHash,
          ),
          value: { lovelace: stateValue },
          label: "creatorSweep",
        }),
        validity({ from: state.claimExpiry + 1 }),
      ],
      { payer: wallet },
    );
  };

  private preparePayments(
    seedUtxo: RevoraSeedUtxo,
    agreementUtxo: UTxO,
    indices: number[],
  ): {
    scripts: RevoraScripts;
    state: AgreementState;
    nextState: AgreementState;
    payments: bigint;
    participantOutputs: ReturnType<typeof output>[];
    uniqueIndices: number[];
  } {
    const scripts = this.getScripts(seedUtxo);
    const state = this.stateFromUtxo(agreementUtxo);
    this.assertCanonicalNft(scripts, state);
    if (state.phase !== "Active") {
      throw new Error("Agreement is not active");
    }

    const uniqueIndices = uniqueParticipantIndices(
      state.participants.length,
      indices,
    );

    let payments = 0n;
    const participants = state.participants.map((participant, index) => {
      if (!uniqueIndices.includes(index)) return participant;
      const amount = outstandingFor(state, participant);
      if (amount < MIN_PARTICIPANT_LOVELACE) {
        throw new Error(
          `Participant ${index} has ${amount} lovelace outstanding, below the ${MIN_PARTICIPANT_LOVELACE} minimum`,
        );
      }
      payments += amount;
      return {
        ...participant,
        paid: participant.paid + amount,
      };
    });

    const allPaid = participants.every(
      (participant) =>
        participant.paid ===
        entitlementLovelace(state.deposited, participant.allocationBps),
    );
    const nextState: AgreementState = {
      ...state,
      participants,
      phase: allPaid ? "Completed" : "Active",
    };

    const participantOutputs = uniqueIndices.map((index) => {
      const participant = state.participants[index];
      return output({
        address: this.addressFor(
          participant.paymentKeyHash,
          participant.stakeKeyHash,
        ),
        value: {
          lovelace: outstandingFor(state, participant),
        },
        label: `participant-${index}`,
      });
    });

    return {
      scripts,
      state,
      nextState,
      payments,
      participantOutputs,
      uniqueIndices,
    };
  }

  createAgreementWithSeed = async (
    wallet: TxWallet,
    input: RevoraAgreementInput,
  ): Promise<RevoraCreateResult> => {
    validateAgreementInput(input);
    const { utxos } = await this.builder.readPayer(wallet);
    const seed = utxos[0];
    if (!seed) throw new Error("No wallet UTxO available for agreement creation");

    const seedUtxo: RevoraSeedUtxo = {
      txHash: seed.txHash,
      outputIndex: seed.outputIndex,
    };
    const scripts = this.getScripts(seedUtxo);
    const built = await this.builder.build(
      [
        spend.pubKey({ utxo: seed, label: "agreementSeed" }),
        mint.plutus({
          script: { code: scripts.mintScript, version: REVORA_LANGUAGE_VERSION },
          redeemer: { data: mConStr0([]) },
          assets: { [REVORA_ASSET_NAME_HEX]: 1n },
        }),
        output({
          address: scripts.agreementAddress,
          value: { lovelace: input.reserve, [scripts.unit]: 1n },
          datum: {
            type: "inline",
            data: agreementDatum(input, scripts.policyId),
          },
          label: "agreement",
        }),
      ],
      { payer: wallet },
    );
    return { built, seedUtxo, scripts };
  };

  createAgreement = async (
    wallet: TxWallet,
    input: RevoraAgreementInput,
  ): Promise<BuiltTx> =>
    (await this.createAgreementWithSeed(wallet, input)).built;
}
