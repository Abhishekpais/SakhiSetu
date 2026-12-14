import { createHmac, randomInt } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";

/**
 * PIN storage: Argon2id over HMAC-SHA256(pin, PIN_PEPPER).
 * A PIN is never logged, never returned to a client and never written to an
 * audit row — only the fact that a PIN operation happened is recorded.
 */

// @node-rs/argon2 defaults to Argon2id; these are the OWASP baseline costs.
const ARGON_OPTIONS = {
  memoryCost: 19456, // 19 MiB
  timeCost: 2,
  parallelism: 1,
} as const;

export function pepper(): string {
  const value = process.env.PIN_PEPPER;
  if (!value || value.length < 16) {
    throw new Error("PIN_PEPPER must be set to at least 16 characters");
  }
  return value;
}

function peppered(pin: string): string {
  return createHmac("sha256", pepper()).update(pin, "utf8").digest("base64");
}

export async function hashPin(pin: string): Promise<string> {
  if (!/^\d+$/.test(pin)) throw new Error("PIN must be digits only");
  return hash(peppered(pin), ARGON_OPTIONS);
}

export async function verifyPinHash(pinHash: string, pin: string): Promise<boolean> {
  if (!/^\d+$/.test(pin)) return false;
  try {
    return await verify(pinHash, peppered(pin), ARGON_OPTIONS);
  } catch {
    return false;
  }
}

/** Weak PINs are rejected before hashing: repeated digits, runs, common picks. */
const COMMON = new Set([
  "0000",
  "1111",
  "2222",
  "3333",
  "4444",
  "5555",
  "6666",
  "7777",
  "8888",
  "9999",
  "1234",
  "4321",
  "1212",
  "2121",
  "1010",
  "0101",
  "1122",
  "2580",
  "0852",
  "112233",
  "123456",
  "654321",
  "121212",
  "111111",
  "000000",
  "12345678",
  "87654321",
  "11111111",
]);

export function isWeakPin(pin: string): boolean {
  if (!/^\d+$/.test(pin)) return true;
  if (pin.length < 4) return true;
  if (COMMON.has(pin)) return true;
  if (new Set(pin).size === 1) return true;

  // strictly ascending or descending run, e.g. 4567 or 8765
  const digits = pin.split("").map(Number) as number[];
  let ascending = true;
  let descending = true;
  for (let i = 1; i < digits.length; i += 1) {
    const prev = digits[i - 1] as number;
    const cur = digits[i] as number;
    if (cur !== prev + 1) ascending = false;
    if (cur !== prev - 1) descending = false;
  }
  if (ascending || descending) return true;

  // repeated blocks, e.g. 1212 or 121212
  if (pin.length % 2 === 0 && pin.slice(0, pin.length / 2) === pin.slice(pin.length / 2)) return true;
  if (pin.length % 3 === 0) {
    const third = pin.length / 3;
    if (pin.slice(0, third).repeat(3) === pin) return true;
  }

  return false;
}

/** Temporary PIN delivered by an automated voice call, never shown to the trigger-er. */
export function generateTemporaryPin(length: number): string {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    let out = "";
    for (let i = 0; i < length; i += 1) out += String(randomInt(0, 10));
    if (!isWeakPin(out)) return out;
  }
  throw new Error("could not generate a PIN");
}
