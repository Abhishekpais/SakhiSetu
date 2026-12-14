import { describe, expect, it } from "vitest";
import { toE164 } from "@/lib/phone";

describe("phone numbers", () => {
  it("normalises Indian numbers to E.164", () => {
    expect(toE164("9876543210")).toBe("+919876543210");
    expect(toE164("098765 43210")).toBe("+919876543210");
    expect(toE164("919876543210")).toBe("+919876543210");
  });

  it("rejects a number that is not a mobile", () => {
    expect(() => toE164("12345")).toThrow(/valid Indian/);
  });
});
