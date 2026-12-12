import { describe, expect, it } from "vitest";
import { formatLovelace, parseAdaToLovelace } from "./format.js";

describe("parseAdaToLovelace", () => {
  it("parses whole and fractional ADA exactly", () => {
    expect(parseAdaToLovelace("2")).toBe(2_000_000n);
    expect(parseAdaToLovelace("1.25")).toBe(1_250_000n);
    expect(parseAdaToLovelace("0.000001")).toBe(1n);
  });
  it("rejects more than six decimals and non-numeric input", () => {
    expect(() => parseAdaToLovelace("1.0000001")).toThrow();
    expect(() => parseAdaToLovelace("abc")).toThrow();
    expect(() => parseAdaToLovelace("")).toThrow();
  });
  it("formats lovelace without floating point", () => {
    expect(formatLovelace(2_000_000n)).toBe("2");
    expect(formatLovelace(1_250_000n)).toBe("1.25");
  });
});
