import { describe, expect, it } from "vitest";
import { calculateSmartPrice } from "@/lib/services/pricing";
import { NAV } from "@/lib/nav";
import { en } from "@/lib/i18n/en";
import { hi } from "@/lib/i18n/hi";
import { kn } from "@/lib/i18n/kn";

describe("Smart Product Pricing Calculator", () => {
  it("calculates suggested selling price with all cost components and 20% margin", () => {
    const res = calculateSmartPrice({
      materialPaise: 15000,
      labourPaise: 10000,
      packagingPaise: 1500,
      transportPaise: 1500,
      overheadPaise: 1000,
      marginPct: 20,
    });

    expect(res.totalCostPaise).toBe(29000);
    expect(res.suggestedPricePaise).toBe(36250);
    expect(res.marginPaise).toBe(7250);
    expect(res.formula).toContain("Cost ₹290.00");
    expect(res.formula).toContain("₹362.50");
  });

  it("handles zero cost and zero margin cleanly", () => {
    const zeroCost = calculateSmartPrice({
      materialPaise: 0,
      labourPaise: 0,
      marginPct: 25,
    });
    expect(zeroCost.totalCostPaise).toBe(0);
    expect(zeroCost.suggestedPricePaise).toBe(0);

    const zeroMargin = calculateSmartPrice({
      materialPaise: 10000,
      labourPaise: 5000,
      marginPct: 0,
    });
    expect(zeroMargin.suggestedPricePaise).toBe(15000);
    expect(zeroMargin.marginPaise).toBe(0);
  });

  it("clamps margin safely between 0% and 80% and rejects negative inputs", () => {
    const res = calculateSmartPrice({
      materialPaise: -500,
      labourPaise: 10000,
      marginPct: 95,
    });
    expect(res.materialPaise).toBe(0);
    expect(res.marginPct).toBe(80);
    expect(res.suggestedPricePaise).toBe(50000);
  });
});

describe("Navigation & Multilingual i18n Keys", () => {
  it("includes all new Leader and Buyer navigation keys in en, hi, and kn", () => {
    const allNavKeys = [...NAV.MEMBER, ...NAV.LEADER, ...NAV.BUYER, ...NAV.OPS].map((n) => n.labelKey);
    for (const key of ["nav.leader.products", "nav.leader.procurement", "nav.buyer.marketplace"]) {
      expect(allNavKeys).toContain(key);
      expect(en[key as keyof typeof en]).toBeTruthy();
      expect(hi[key as keyof typeof hi]).toBeTruthy();
      expect(kn[key as keyof typeof kn]).toBeTruthy();
    }
  });
});
