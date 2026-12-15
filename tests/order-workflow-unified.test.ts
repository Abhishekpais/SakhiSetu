import { describe, expect, it } from "vitest";
import { computeNegotiationAnalysis } from "@/lib/services/ai-negotiation";
import { EXPIRED_VOTE_REASON } from "@/lib/services/order-workflow";

describe("Unified Order Workflow & AI Price Negotiation", () => {
  it("computes transparent cost, per-unit cost, AI range, and detects below-cost buyer offer", () => {
    const res = computeNegotiationAnalysis({
      quantity: 100,
      materialPaise: 400_000, // ₹4,000
      labourPaise: 200_000, // ₹2,000
      packagingPaise: 50_000, // ₹500
      transportPaise: 50_000, // ₹500
      otherPaise: 0,
      wastagePct: 0,
      marginPct: 30,
      buyerOfferPaise: 600_000, // ₹6,000 (below ₹7,000 cost!)
    });

    expect(res.totalCostPaise).toBe(700_000);
    expect(res.costPerUnitPaise).toBe(7_000);
    expect(res.shgSuggestedTotalPaise).toBe(1_000_000); // ₹10,000
    expect(res.belowCost).toBe(true);
    expect(res.expectedGrossProfitPaise).toBe(-100_000);
    expect(res.recommendation).toContain("below total production cost");
  });

  it("evaluates profitable buyer offer accurately without fabricating external prices", () => {
    const res = computeNegotiationAnalysis({
      quantity: 100,
      materialPaise: 400_000,
      labourPaise: 200_000,
      packagingPaise: 50_000,
      transportPaise: 50_000,
      otherPaise: 0,
      wastagePct: 0,
      marginPct: 30,
      buyerOfferPaise: 1_000_000, // ₹10,000
    });

    expect(res.belowCost).toBe(false);
    expect(res.expectedGrossProfitPaise).toBe(300_000);
    expect(res.expectedMarginPct).toBe(30);
  });

  it("defines the exact automatic expired vote rejection reason", () => {
    expect(EXPIRED_VOTE_REASON).toBe("Required SHG approval threshold not reached before deadline.");
  });
});
