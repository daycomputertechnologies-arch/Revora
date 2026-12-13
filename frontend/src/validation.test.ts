import { describe, expect, it } from "vitest";
import { MAX_PARTICIPANTS, MIN_CLAIM_WINDOW_MS } from "@revora/off-chain";
import {
  keyHashesFromAddress,
  validateClaimTimes,
  validateFormParticipants,
} from "./validation.js";

const address =
  "addr_test1qrxlyaqdeh8z2j36p9mjgt8e7zkgkwyfrmj3qvw4tfye5nunnnt00nk9zjwtte8tl6v6a8waxxgdl4mxrvtr9y8damkqymjfpd";

const row = (overrides: Partial<{ address: string; allocationBps: number }> = {}) => ({
  address,
  allocationBps: 10_000,
  ...overrides,
});

describe("keyHashesFromAddress", () => {
  it("extracts payment and stake key hashes", () => {
    expect(keyHashesFromAddress(address)).toEqual({
      paymentKeyHash: "cdf2740dcdce254a3a0977242cf9f0ac8b38891ee51031d55a499a4f",
      stakeKeyHash: "939cd6f7cec5149cb5e4ebfe99ae9ddd3190dfd7661b163290edeeec",
    });
  });

  it("rejects malformed addresses with helpful errors", () => {
    expect(() => keyHashesFromAddress("not-an-address")).toThrow(/must start with/);
    expect(() => keyHashesFromAddress("addr_test1short")).toThrow(/incomplete or truncated/);
    expect(() => keyHashesFromAddress("addr_test1qquhp42pg6h88ge40glf0mtwle9ntrem7sum6tuusqjx2w5")).toThrow(/checksum/);
  });

  it("rejects addresses without a stake credential", () => {
    expect(() =>
      keyHashesFromAddress(
        "addr_test1vrxlyaqdeh8z2j36p9mjgt8e7zkgkwyfrmj3qvw4tfye5ncne39j2",
      ),
    ).toThrow();
  });
});

describe("validateFormParticipants", () => {
  it("accepts a valid single participant", () => {
    expect(() => validateFormParticipants([row()])).not.toThrow();
  });

  it("rejects zero rows", () => {
    expect(() => validateFormParticipants([])).toThrow();
  });

  it("rejects more than the maximum participant count", () => {
    const rows = Array.from({ length: MAX_PARTICIPANTS + 1 }, (_, index) =>
      row({ address: `${address}${index}` }),
    );
    expect(() => validateFormParticipants(rows)).toThrow();
  });

  it("rejects non-positive and fractional allocations", () => {
    expect(() => validateFormParticipants([row({ allocationBps: 0 })])).toThrow();
    expect(() => validateFormParticipants([row({ allocationBps: -1 })])).toThrow();
    expect(() => validateFormParticipants([row({ allocationBps: 1.5 })])).toThrow();
  });

  it("rejects a total that is not exactly 10,000 basis points", () => {
    expect(() => validateFormParticipants([row({ allocationBps: 9_999 })])).toThrow();
  });

  it("rejects duplicate address pairs", () => {
    expect(() =>
      validateFormParticipants([
        row({ allocationBps: 5_000 }),
        row({ allocationBps: 5_000 }),
      ]),
    ).toThrow();
  });
});

describe("validateClaimTimes", () => {
  it("accepts a window at least the minimum length", () => {
    expect(() => validateClaimTimes(1_000, 1_000 + MIN_CLAIM_WINDOW_MS)).not.toThrow();
  });

  it("rejects windows shorter than the minimum", () => {
    expect(() => validateClaimTimes(1_000, 1_000 + MIN_CLAIM_WINDOW_MS - 1)).toThrow();
  });

  it("rejects non-integer values", () => {
    expect(() => validateClaimTimes(1.5, MIN_CLAIM_WINDOW_MS + 1)).toThrow();
  });
});
