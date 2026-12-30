import { randomInt } from "crypto";

// No 0/O or 1/I, so a reference can be read over the phone
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

/** Unique human-readable reference, e.g. RFQ-2026-7KQ2MXTB */
export function newReference(prefix: string): string {
  const code = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return `${prefix}-${new Date().getFullYear()}-${code}`;
}
