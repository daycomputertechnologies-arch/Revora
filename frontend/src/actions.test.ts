import { describe, expect, it } from "vitest";
import type { AgreementState } from "@revora/off-chain";
import {
  actionAvailability,
  outstandingRows,
  participantIndexFor,
  waitForAgreement,
} from "./actions.js";

const state: AgreementState = {
  agreementNftPolicy: "policy",
  agreementNftName: "name",
  creatorPaymentKeyHash: "creator",
  creatorStakeKeyHash: "creator-stake",
  participants: [
    {
      paymentKeyHash: "alice",
      stakeKeyHash: "alice-stake",
      allocationBps: 6_000,
      paid: 10_000n,
    },
    {
      paymentKeyHash: "bob",
      stakeKeyHash: "bob-stake",
      allocationBps: 4_000,
      paid: 40_000n,
    },
  ],
  phase: "Active",
  claimStart: 1_000,
  claimExpiry: 2_000,
  deposited: 100_000n,
  reserve: 2_000n,
};

const availability = (now: number, isCreator = true, participantIndex: number | null = 0) =>
  actionAvailability({ state, now, isCreator, participantIndex });

describe("participantIndexFor", () => {
  it("returns the participant index", () => {
    expect(participantIndexFor(state, "bob")).toBe(1);
  });

  it("returns null when the wallet is not a participant", () => {
    expect(participantIndexFor(state, "carol")).toBeNull();
  });
});

describe("actionAvailability", () => {
  it("allows fund and cancel only before the claim window", () => {
    expect(availability(999).fund).toBe(true);
    expect(availability(999).cancel).toBe(true);
    expect(availability(1_000).fund).toBe(false);
    expect(availability(1_000).cancel).toBe(false);
  });

  it("allows distribute and claim only inside the claim window", () => {
    expect(availability(999).distribute).toBe(false);
    expect(availability(999).claim).toBe(false);
    expect(availability(1_000).distribute).toBe(true);
    expect(availability(1_000).claim).toBe(true);
    expect(availability(1_999).distribute).toBe(true);
    expect(availability(1_999).claim).toBe(true);
    expect(availability(2_000).distribute).toBe(false);
    expect(availability(2_000).claim).toBe(false);
  });

  it("allows sweep only after the claim window", () => {
    expect(availability(1_999).sweep).toBe(false);
    expect(availability(2_000).sweep).toBe(true);
  });

  it("requires the creator for fund, distribute and cancel", () => {
    expect(availability(999, false).fund).toBe(false);
    expect(availability(1_000, false).distribute).toBe(false);
    expect(availability(999, false).cancel).toBe(false);
  });

  it("requires a participant index for claim", () => {
    expect(availability(1_000, false, null).claim).toBe(false);
  });

  it("allows sweep without creator or participant rights", () => {
    expect(availability(2_000, false, null).sweep).toBe(true);
  });

  it("closes actions on completed agreements", () => {
    const completed = { ...state, phase: "Completed" as const };
    const result = actionAvailability({
      state: completed,
      now: 1_500,
      isCreator: true,
      participantIndex: 0,
    });
    expect(result).toEqual({
      fund: false,
      distribute: false,
      claim: false,
      cancel: false,
      sweep: false,
    });
  });
});

describe("outstandingRows", () => {
  it("returns positive entitlements minus paid and excludes zero rows", () => {
    expect(outstandingRows(state)).toEqual([
      { index: 0, participant: state.participants[0], outstanding: 50_000n },
    ]);
  });
});

describe("waitForAgreement", () => {
  it("returns the first agreement UTxO", async () => {
    const utxo = { input: { txHash: "tx", outputIndex: 0 }, output: { amount: [] } };
    const contract = {
      findAgreementUtxos: async () => [utxo],
    } as never;

    await expect(
      waitForAgreement(contract, { txHash: "tx", outputIndex: 0 }, 100),
    ).resolves.toBe(utxo);
  });

  it("times out with a clear error", async () => {
    const contract = {
      findAgreementUtxos: async () => [],
    } as never;

    await expect(
      waitForAgreement(contract, { txHash: "tx", outputIndex: 0 }, 20),
    ).rejects.toThrow("Agreement was not indexed in time");
  });
});
