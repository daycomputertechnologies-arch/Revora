import { describe, expect, it } from "vitest";
import {
  agreementKey,
  loadAgreements,
  markTerminal,
  removeAgreement,
  saveAgreement,
} from "./agreement-store.js";

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

const seed = { txHash: "aa", outputIndex: 0 };

describe("agreement store", () => {
  it("keys agreements by seed", () => {
    expect(agreementKey(seed)).toBe("aa#0");
  });

  it("starts empty and saves an agreement", () => {
    const memory = memoryStorage();
    expect(loadAgreements(memory)).toEqual([]);

    saveAgreement(memory, {
      seed,
      policyId: "bb",
      address: "addr_test1...",
      createdAt: 1,
    });

    expect(loadAgreements(memory)).toHaveLength(1);
    expect(loadAgreements(memory)[0].policyId).toBe("bb");
  });

  it("replaces an existing seed instead of duplicating it", () => {
    const memory = memoryStorage();
    saveAgreement(memory, {
      seed,
      policyId: "bb",
      address: "addr_test1...",
      createdAt: 1,
    });
    saveAgreement(memory, {
      seed,
      policyId: "cc",
      address: "addr_test1...",
      createdAt: 2,
    });

    expect(loadAgreements(memory)).toHaveLength(1);
    expect(loadAgreements(memory)[0].policyId).toBe("cc");
  });

  it("records a terminal state", () => {
    const memory = memoryStorage();
    saveAgreement(memory, {
      seed,
      policyId: "bb",
      address: "addr_test1...",
      createdAt: 1,
    });

    markTerminal(memory, seed, {
      action: "cancelled",
      txHash: "cc",
      at: 2,
    });

    expect(loadAgreements(memory)[0].terminal?.action).toBe("cancelled");
  });

  it("removes an agreement", () => {
    const memory = memoryStorage();
    saveAgreement(memory, {
      seed,
      policyId: "bb",
      address: "addr_test1...",
      createdAt: 1,
    });

    removeAgreement(memory, seed);
    expect(loadAgreements(memory)).toEqual([]);
  });

  it("returns an empty list for malformed stored JSON", () => {
    const memory = memoryStorage();
    memory.setItem("revora.agreements.v1", "{not json");
    expect(loadAgreements(memory)).toEqual([]);
  });
});
