const LOVELACE_DECIMALS = 6;
const LOVELACE_FACTOR = 10n ** BigInt(LOVELACE_DECIMALS);

export function parseAdaToLovelace(value: string): bigint {
  const trimmed = value.trim();
  if (!/^\d+(?:\.\d{1,6})?$/.test(trimmed)) {
    throw new Error("Enter an ADA amount with at most six decimal places");
  }

  const [whole, fraction = ""] = trimmed.split(".");
  const padded = fraction.padEnd(LOVELACE_DECIMALS, "0");
  return BigInt(whole) * LOVELACE_FACTOR + BigInt(padded || "0");
}

export function formatLovelace(value: bigint): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const whole = absolute / LOVELACE_FACTOR;
  const fraction = (absolute % LOVELACE_FACTOR)
    .toString()
    .padStart(LOVELACE_DECIMALS, "0")
    .replace(/0+$/, "");
  const formatted = fraction.length > 0 ? `${whole}.${fraction}` : whole.toString();
  return negative ? `-${formatted}` : formatted;
}
