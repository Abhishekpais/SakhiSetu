import { beforeAll, describe, expect, it } from "vitest";

beforeAll(() => {
  process.env.PIN_PEPPER = "test-pepper-value-with-enough-length";
});

describe("weak PIN rules", () => {
  it("rejects repeated digits, runs and common picks", async () => {
    const { isWeakPin } = await import("@/lib/pin");
    for (const pin of ["0000", "111111", "1234", "4321", "1212", "123456", "87654321"]) {
      expect(isWeakPin(pin), pin).toBe(true);
    }
  });

  it("accepts a normal PIN", async () => {
    const { isWeakPin } = await import("@/lib/pin");
    for (const pin of ["4821", "246813", "135792", "25803691"]) {
      expect(isWeakPin(pin), pin).toBe(false);
    }
  });
});

describe("PIN hashing", () => {
  it("hashes with a pepper and verifies without ever storing the PIN", async () => {
    const { hashPin, verifyPinHash } = await import("@/lib/pin");
    const hash = await hashPin("4821");
    expect(hash).not.toContain("4821");
    expect(await verifyPinHash(hash, "4821")).toBe(true);
    expect(await verifyPinHash(hash, "4822")).toBe(false);
  });

  it("refuses to work without a pepper", async () => {
    const { pepper } = await import("@/lib/pin");
    const saved = process.env.PIN_PEPPER;
    delete process.env.PIN_PEPPER;
    expect(() => pepper()).toThrow();
    process.env.PIN_PEPPER = saved;
  });
});
