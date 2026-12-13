import { ProviderError, TxConfirmTimeoutError, TxPlanError } from "@meshsdk/core";
import type { BuiltTx, TxInclusion } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import {
  agreementDatum,
  agreementStateFromJson,
  agreementStateValue,
  cancelRedeemerData,
  classifySubmitError,
  claimRedeemerData,
  distributeRedeemerData,
  encodeAgreementState,
  entitlementLovelace,
  outstandingFor,
  REVORA_ASSET_NAME_HEX,
  RevoraContract,
  RevoraSubmitError,
  submitAgreementTx,
  sweepRedeemerData,
  uniqueParticipantIndices,
  validateAgreementInput,
  type AgreementState,
  type PlutusJsonNode,
  type RevoraAgreementInput,
  type RevoraProvider,
} from "./revora.js";

const valid: RevoraAgreementInput = {
  creatorPaymentKeyHash: "11".repeat(28),
  creatorStakeKeyHash: "22".repeat(28),
  participants: [
    { paymentKeyHash: "33".repeat(28), stakeKeyHash: "44".repeat(28), allocationBps: 5000 },
    { paymentKeyHash: "55".repeat(28), stakeKeyHash: "66".repeat(28), allocationBps: 3000 },
    { paymentKeyHash: "77".repeat(28), stakeKeyHash: "88".repeat(28), allocationBps: 2000 },
  ],
  claimStart: 1_800_000_000_000,
  claimExpiry: 1_802_592_000_000,
  reserve: 5_000_000n,
};

describe("REVORA off-chain accounting", () => {
  it("accepts valid allocation totals", () => {
    expect(() => validateAgreementInput(valid)).not.toThrow();
  });

  it("rejects allocations that do not total 10,000 bps", () => {
    expect(() =>
      validateAgreementInput({
        ...valid,
        participants: valid.participants.map((participant, index) =>
          index === 2 ? { ...participant, allocationBps: 1000 } : participant,
        ),
      }),
    ).toThrow(/10,000/);
  });

  it("uses integer lovelace and floor rounding", () => {
    expect(entitlementLovelace(175_000_001n, 5000)).toBe(87_500_000n);
    expect(entitlementLovelace(175_000_001n, 3000)).toBe(52_500_000n);
  });

  it("rejects duplicate participant address pairs", () => {
    expect(() =>
      validateAgreementInput({
        ...valid,
        participants: [valid.participants[0], valid.participants[0]],
      }),
    ).toThrow(/unique/);
  });

  it("deduplicates valid participant index requests", () => {
    expect(uniqueParticipantIndices(3, [2, 0, 2])).toEqual([2, 0]);
  });

  it("rejects empty, negative, fractional and out-of-range indices", () => {
    expect(() => uniqueParticipantIndices(3, [])).toThrow(/At least one/);
    expect(() => uniqueParticipantIndices(3, [-1])).toThrow(/out of range/);
    expect(() => uniqueParticipantIndices(3, [1.5])).toThrow(/out of range/);
    expect(() => uniqueParticipantIndices(3, [3])).toThrow(/out of range/);
  });
});

describe("REVORA redeemer encoding", () => {
  it("encodes Distribute indices as one list field", () => {
    const data = distributeRedeemerData([0, 2]) as {
      alternative: number;
      fields: unknown[];
    };
    expect(data.alternative).toBe(1);
    expect(data.fields).toEqual([[0, 2]]);
  });

  it("encodes Claim as constructor 2 with one index field", () => {
    const data = claimRedeemerData(3) as {
      alternative: number;
      fields: unknown[];
    };
    expect(data.alternative).toBe(2);
    expect(data.fields).toEqual([3]);
  });

  it("encodes Cancel and Sweep as nullary constructors", () => {
    expect(cancelRedeemerData()).toMatchObject({
      alternative: 3,
      fields: [],
    });
    expect(sweepRedeemerData()).toMatchObject({
      alternative: 4,
      fields: [],
    });
  });
});

describe("REVORA datum encoding", () => {
  it("encodes metadata None as constructor 1 and Some as constructor 0", () => {
    const without = agreementDatum(valid, "aa".repeat(28)) as {
      fields: unknown[];
    };
    expect(without.fields[10]).toMatchObject({ alternative: 1, fields: [] });

    const withHash = agreementDatum(
      { ...valid, metadataHash: "ff" },
      "aa".repeat(28),
    ) as { fields: unknown[] };
    expect(withHash.fields[10]).toMatchObject({
      alternative: 0,
      fields: ["ff"],
    });
  });
});

function participantJson(
  payment: string,
  stake: string,
  bps: number,
  paid: bigint,
): PlutusJsonNode {
  return {
    constructor: 0,
    fields: [
      { bytes: payment },
      { bytes: stake },
      { int: bps },
      { int: paid },
    ],
  };
}

const agreementJson: PlutusJsonNode = {
  constructor: 0,
  fields: [
    { bytes: "aa".repeat(28) },
    { bytes: REVORA_ASSET_NAME_HEX },
    { bytes: "11".repeat(28) },
    { bytes: "22".repeat(28) },
    {
      list: [
        participantJson("33".repeat(28), "44".repeat(28), 5000, 0n),
        participantJson("55".repeat(28), "66".repeat(28), 3000, 0n),
        participantJson("77".repeat(28), "88".repeat(28), 2000, 0n),
      ],
    },
    { constructor: 0, fields: [] },
    { int: 1_800_000_000_000n },
    { int: 1_802_592_000_000n },
    { int: 175_000_001n },
    { int: 5_000_000n },
    { constructor: 0, fields: [{ bytes: "ff" }] },
  ],
};

describe("REVORA datum decoding", () => {
  it("maps the JSON datum into a typed agreement state", () => {
    const state = agreementStateFromJson(agreementJson);
    expect(state).toEqual({
      agreementNftPolicy: "aa".repeat(28),
      agreementNftName: REVORA_ASSET_NAME_HEX,
      creatorPaymentKeyHash: "11".repeat(28),
      creatorStakeKeyHash: "22".repeat(28),
      participants: [
        {
          paymentKeyHash: "33".repeat(28),
          stakeKeyHash: "44".repeat(28),
          allocationBps: 5000,
          paid: 0n,
        },
        {
          paymentKeyHash: "55".repeat(28),
          stakeKeyHash: "66".repeat(28),
          allocationBps: 3000,
          paid: 0n,
        },
        {
          paymentKeyHash: "77".repeat(28),
          stakeKeyHash: "88".repeat(28),
          allocationBps: 2000,
          paid: 0n,
        },
      ],
      phase: "Active",
      claimStart: 1_800_000_000_000,
      claimExpiry: 1_802_592_000_000,
      deposited: 175_000_001n,
      reserve: 5_000_000n,
      metadataHash: "ff",
    });
  });

  it("treats bigint constructor tags from CBOR decoding as numbers", () => {
    const json = {
      constructor: 0n,
      fields: agreementJson.fields.map((field, index) =>
        index === 5 ? { constructor: 0n, fields: [] } : field,
      ),
    } as unknown as PlutusJsonNode;
    expect(agreementStateFromJson(json).phase).toBe("Active");
  });

  it("re-encodes the state with the same field order", () => {
    const data = encodeAgreementState(agreementStateFromJson(agreementJson)) as {
      alternative: number;
      fields: unknown[];
    };
    expect(data.alternative).toBe(0);
    expect(data.fields).toHaveLength(11);
    expect(data.fields[5]).toMatchObject({ alternative: 0, fields: [] });
    expect(data.fields[10]).toMatchObject({
      alternative: 0,
      fields: ["ff"],
    });
    expect((data.fields[4] as unknown[]).length).toBe(3);
  });
});

describe("REVORA state accounting", () => {
  const base: AgreementState = agreementStateFromJson(agreementJson);

  it("state value matches reserve + outstanding + residual", () => {
    expect(agreementStateValue(base)).toBe(180_000_001n);
  });

  it("state value decreases by exactly the payments made", () => {
    const partiallyPaid: AgreementState = {
      ...base,
      participants: base.participants.map((participant, index) =>
        index === 0 ? { ...participant, paid: 87_500_000n } : participant,
      ),
    };
    expect(agreementStateValue(partiallyPaid)).toBe(92_500_001n);
  });

  it("outstanding is entitlement minus paid", () => {
    expect(outstandingFor(base, base.participants[0])).toBe(87_500_000n);
    expect(
      outstandingFor(base, { ...base.participants[0], paid: 7_500_000n }),
    ).toBe(80_000_000n);
  });
});

describe("REVORA script parameterisation", () => {
  it("applies the seed and asset name into both scripts", () => {
    const contract = new RevoraContract({
      network: "preview",
      provider: {} as RevoraProvider,
      wallet: {} as never,
    });
    const scripts = contract.getScripts({
      txHash: "ab".repeat(32),
      outputIndex: 0,
    });

    expect(scripts.spendScript).toMatch(/^[0-9a-f]+$/);
    expect(scripts.mintScript).toMatch(/^[0-9a-f]+$/);
    expect(scripts.policyId).toHaveLength(56);
    expect(scripts.unit).toBe(scripts.policyId + REVORA_ASSET_NAME_HEX);
    expect(scripts.agreementAddress.length).toBeGreaterThan(0);
  });
});

type FakeBuilt = {
  txHash: string;
  calls: string[];
  signOptions?: unknown;
  inclusionOptions?: unknown;
  sign: (options?: unknown) => Promise<unknown>;
  submit: (options?: unknown) => Promise<unknown>;
  awaitInclusion: (options?: unknown) => Promise<TxInclusion>;
};

function makeBuilt(overrides: Partial<FakeBuilt> = {}): FakeBuilt {
  const built: FakeBuilt = {
    txHash: "ab".repeat(32),
    calls: [],
    sign: async (options) => {
      built.calls.push("sign");
      built.signOptions = options;
      return built;
    },
    submit: async () => {
      built.calls.push("submit");
      return built;
    },
    awaitInclusion: async (options) => {
      built.calls.push("awaitInclusion");
      built.inclusionOptions = options;
      return {
        txHash: built.txHash,
        slot: 42,
        block: "cd".repeat(32),
        blockHeight: 7,
      };
    },
    ...overrides,
  };
  return built;
}

function asBuilt(fake: FakeBuilt): BuiltTx {
  return fake as unknown as BuiltTx;
}

describe("REVORA submission", () => {
  it("signs, submits and waits for inclusion in order", async () => {
    const built = makeBuilt();
    const result = await submitAgreementTx(asBuilt(built));

    expect(built.calls).toEqual(["sign", "submit", "awaitInclusion"]);
    expect(result).toEqual({
      txHash: built.txHash,
      submitted: true,
      confirmed: true,
      inclusion: {
        txHash: built.txHash,
        slot: 42,
        block: "cd".repeat(32),
        blockHeight: 7,
      },
    });
  });

  it("skips confirmation when asked to", async () => {
    const built = makeBuilt();
    const result = await submitAgreementTx(asBuilt(built), {
      waitForConfirmation: false,
    });

    expect(built.calls).toEqual(["sign", "submit"]);
    expect(result).toEqual({
      txHash: built.txHash,
      submitted: true,
      confirmed: false,
    });
  });

  it("signs with the given wallet and forwards confirmation options", async () => {
    const built = makeBuilt();
    const wallet = { signTx: async () => "00" };

    await submitAgreementTx(asBuilt(built), {
      wallet: wallet as never,
      timeoutMs: 12_000,
      pollMs: 1_000,
    });

    expect(built.signOptions).toMatchObject({ signers: wallet });
    expect(built.inclusionOptions).toMatchObject({
      timeoutMs: 12_000,
      pollMs: 1_000,
    });
  });

  it("normalizes a declined signature", async () => {
    const built = makeBuilt({
      sign: async () => {
        throw new TxPlanError("SIGN_DECLINED", "user declined");
      },
    });

    await expect(submitAgreementTx(asBuilt(built))).rejects.toMatchObject({
      name: "RevoraSubmitError",
      code: "sign-declined",
      retryable: false,
    });
  });

  it("treats a confirmation timeout as retryable and keeps the hash", async () => {
    const built = makeBuilt({
      awaitInclusion: async () => {
        throw new TxPlanError("CONFIRM_TIMEOUT", "not seen");
      },
    });

    await expect(submitAgreementTx(asBuilt(built))).rejects.toMatchObject({
      code: "confirmation-timeout",
      retryable: true,
      txHash: built.txHash,
    });
  });

  it("returns unconfirmed when the provider cannot observe", async () => {
    const built = makeBuilt({
      awaitInclusion: async () => {
        throw new TxPlanError("CANNOT_OBSERVE", "no fetcher");
      },
    });

    const result = await submitAgreementTx(asBuilt(built));

    expect(result).toEqual({
      txHash: built.txHash,
      submitted: true,
      confirmed: false,
      confirmationUnavailable: true,
    });
  });
});

describe("REVORA submit error classification", () => {
  it("maps MeshJS error classes to REVORA codes", () => {
    expect(
      classifySubmitError(new TxPlanError("REJECTED", "ledger refused")),
    ).toBe("rejected");
    expect(
      classifySubmitError(new TxPlanError("SUBMIT_FAILED", "unknown outcome")),
    ).toBe("submit-unknown");
    expect(
      classifySubmitError(
        new ProviderError("rate limited", { kind: "rateLimited" }),
      ),
    ).toBe("provider");
    expect(
      classifySubmitError(new TxConfirmTimeoutError("ab".repeat(32), 1_000)),
    ).toBe("confirmation-timeout");
    expect(classifySubmitError(new Error("boom"))).toBe("unknown");
  });

  it("wraps unknown errors with the transaction hash", () => {
    const error = new RevoraSubmitError("unknown", "boom", {
      txHash: "ab".repeat(32),
    });
    expect(error.name).toBe("RevoraSubmitError");
    expect(error.retryable).toBe(false);
  });
});
