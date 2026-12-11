import { describe, expect, it } from "vitest";

import {
  cancelRedeemerData,
  claimRedeemerData,
  distributeRedeemerData,
  entitlementLovelace,
  sweepRedeemerData,
  validateAgreementInput,
  type RevoraAgreementInput,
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
