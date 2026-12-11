import {
  applyParamsToScript,
  builtinByteString,
  mConStr0,
  mConStr1,
  mConStr2,
  mConStr3,
  mConStr,
  mint,
  output,
  outputReference,
  resolveScriptHash,
  spend,
  TxBuilder,
  TxWallet,
  type BuiltTx,
  type IFetcher,
  type ISubmitter,
  type NetworkInput,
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

export function entitlementLovelace(
  deposited: bigint,
  allocationBps: number,
): bigint {
  return (deposited * BigInt(allocationBps)) / BigInt(BASIS_POINTS);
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
      ? mConStr1([input.metadataHash])
      : mConStr0([]),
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

export class RevoraContract {
  private readonly builder: TxBuilder;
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

  createAgreement = async (
    wallet: TxWallet,
    input: RevoraAgreementInput,
  ): Promise<BuiltTx> => {
    validateAgreementInput(input);
    const { utxos } = await this.builder.readPayer(wallet);
    const seed = utxos[0];
    if (!seed) throw new Error("No wallet UTxO available for agreement creation");

    const scripts = this.getScripts(seed);
    return this.builder.build(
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
  };
}
