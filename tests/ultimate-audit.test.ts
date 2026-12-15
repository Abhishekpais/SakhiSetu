import { describe, expect, it } from "vitest";
import { calculateSmartPrice } from "@/lib/services/pricing";
import { tallyVote } from "@/lib/vote";
import {
  assertCanConfirmBulkOrder,
  assertCanStartSamplePrep,
  assertCanSubmitSampleToBuyer,
} from "@/lib/services/sample-workflow";
import { isWeakPin } from "@/lib/pin";

describe("Phase 4: Financial Calculations Audit", () => {
  it("computes exact total cost ₹7,000, selling price ₹10,000, and gross profit ₹3,000 at 30% margin", () => {
    const res = calculateSmartPrice({
      materialPaise: 400_000, // ₹4,000
      labourPaise: 200_000, // ₹2,000
      packagingPaise: 50_000, // ₹500
      transportPaise: 50_000, // ₹500
      overheadPaise: 0,
      marginPct: 30,
    });

    expect(res.totalCostPaise).toBe(700_000); // ₹7,000
    expect(res.suggestedPricePaise).toBe(1_000_000); // ₹10,000
    expect(res.marginPaise).toBe(300_000); // ₹3,000
  });

  it("handles zero-value and negative financial inputs safely without NaN or negative totals", () => {
    const zeroRes = calculateSmartPrice({
      materialPaise: 0,
      labourPaise: 0,
      packagingPaise: 0,
      transportPaise: 0,
      overheadPaise: 0,
      marginPct: 20,
    });
    expect(zeroRes.totalCostPaise).toBe(0);
    expect(zeroRes.suggestedPricePaise).toBe(0);
    expect(zeroRes.marginPaise).toBe(0);

    const negRes = calculateSmartPrice({
      materialPaise: -1000,
      labourPaise: -500,
      marginPct: -10,
    });
    expect(negRes.totalCostPaise).toBe(0);
    expect(negRes.marginPct).toBe(0);
    expect(negRes.suggestedPricePaise).toBe(0);
  });
});

describe("Phase 3: SHG Voting Situations A–F", () => {
  it("Situation A: All 12 members approve -> PASSED", () => {
    const t = tallyVote({
      activeMembers: 12,
      quorumPct: 60,
      requiresTwoThirds: false,
      counts: { YES: 12, NO: 0, ABSTAIN: 0 },
    });
    expect(t.quorumMet).toBe(true);
    expect(t.passed).toBe(true);
    expect(t.reason).toBe("PASSED");
  });

  it("Situation B: Majority rejects (3 YES, 7 NO) -> REJECTED_MAJORITY", () => {
    const t = tallyVote({
      activeMembers: 12,
      quorumPct: 60,
      requiresTwoThirds: false,
      counts: { YES: 3, NO: 7, ABSTAIN: 0 },
    });
    expect(t.quorumMet).toBe(true);
    expect(t.passed).toBe(false);
    expect(t.reason).toBe("REJECTED_MAJORITY");
  });

  it("Situation C: Tied vote (5 YES, 5 NO) -> REJECTED_MAJORITY", () => {
    const t = tallyVote({
      activeMembers: 12,
      quorumPct: 60,
      requiresTwoThirds: false,
      counts: { YES: 5, NO: 5, ABSTAIN: 0 },
    });
    expect(t.quorumMet).toBe(true);
    expect(t.passed).toBe(false);
    expect(t.reason).toBe("REJECTED_MAJORITY");
  });

  it("Situation D: Non-voting members (8 YES, 4 silent) meet 60% quorum -> PASSED", () => {
    const t = tallyVote({
      activeMembers: 12,
      quorumPct: 60,
      requiresTwoThirds: false,
      counts: { YES: 8, NO: 0, ABSTAIN: 0 },
    });
    expect(t.quorumRequired).toBe(8);
    expect(t.quorumMet).toBe(true);
    expect(t.passed).toBe(true);
  });

  it("Situation E: Deadline expires with low turnout (5/12 < 60% quorum) -> REJECTED_NO_QUORUM", () => {
    const t = tallyVote({
      activeMembers: 12,
      quorumPct: 60,
      requiresTwoThirds: false,
      counts: { YES: 5, NO: 0, ABSTAIN: 0 },
    });
    expect(t.quorumMet).toBe(false);
    expect(t.passed).toBe(false);
    expect(t.reason).toBe("REJECTED_NO_QUORUM");
  });

  it("Situation F: Final bulk order requires 2/3 supermajority", () => {
    const fail = tallyVote({
      activeMembers: 12,
      quorumPct: 60,
      requiresTwoThirds: true,
      counts: { YES: 7, NO: 4, ABSTAIN: 1 },
    });
    expect(fail.passed).toBe(false);

    const pass = tallyVote({
      activeMembers: 12,
      quorumPct: 60,
      requiresTwoThirds: true,
      counts: { YES: 8, NO: 4, ABSTAIN: 0 },
    });
    expect(pass.passed).toBe(true);
  });
});

describe("Phase 6 & 8: Workflow Bypass Prevention & PIN Security", () => {
  it("prevents bypassing any mandatory approval gate", () => {
    expect(() =>
      assertCanStartSamplePrep({
        workflowStatus: "VOTING_IN_PROGRESS",
        needsSecondVote: false,
        hasPassedPreVote: false,
      }),
    ).toThrow();

    expect(() =>
      assertCanSubmitSampleToBuyer({
        workflowStatus: "SHG_APPROVED",
        hasPassedPreVote: true,
      }),
    ).toThrow("SAMPLE_NOT_READY");

    expect(() =>
      assertCanConfirmBulkOrder({
        workflowStatus: "BUYER_APPROVED",
        hasBuyerApproval: true,
        hasPassedFinalVote: false,
      }),
    ).toThrow("FINAL_SHG_VOTE_REQUIRED");
  });

  it("rejects weak/predictable PINs", () => {
    expect(isWeakPin("0000")).toBe(true);
    expect(isWeakPin("1234")).toBe(true);
    expect(isWeakPin("111111")).toBe(true);
    expect(isWeakPin("4821")).toBe(false);
  });
});
