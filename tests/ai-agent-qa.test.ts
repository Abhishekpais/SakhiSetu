import { describe, expect, it } from "vitest";
import {
  detectInputLanguage,
  extractOrderCode,
  isCheckNewOrderQuery,
  isQuestion,
  parseAction,
  parseLogUnitsIntent,
  parseNavigationWithRoleCheck,
  parseTransferIntent,
  parseVoteIntent,
} from "@/lib/agent/intent";
import { planForOrder } from "@/lib/agent/planner";
import { hasUnsupportedAmount } from "@/lib/agent/prompt";
import type { OrderFacts } from "@/lib/agent/tools";

function baseFacts(overrides: Partial<OrderFacts["order"]> = {}, vote: OrderFacts["vote"] = null): OrderFacts {
  return {
    order: {
      id: "ord_104",
      code: "ORD-1004",
      title: "Cotton Garments",
      units: 10,
      unitLabel: "pieces",
      status: "SAMPLE_PENDING",
      sampleStatus: "NOT_SENT",
      dueAt: new Date(Date.now() + 7 * 86400_000).toISOString(),
      pricePaise: 250_000,
      totalPaise: 262_500,
      transportPaise: 0,
      buyerOrg: "Test Buyer",
      requiresTwoThirds: false,
      buyerApprovedDeliveryAt: null,
      ...overrides,
    },
    quote: {
      materialPaise: 120_000,
      labourPaise: 80_000,
      transportPaise: 0,
      marginPaise: 50_000,
      feePaise: 12_500,
    },
    vote,
    allocations: [],
    activeMembers: 3,
    verifiedUnits: 0,
    handoffs: [],
    invoice: { advancePaise: 78_750, balancePaise: 183_750, status: "DRAFT" },
    payouts: [],
    paySlipCount: 0,
    disputes: [],
    ledger: [],
    gate: { votePassed: false, deliveryApproved: false, blockers: ["vote", "delivery"] },
  };
}

describe("AI Agent QA Suite (30 cases)", () => {
  // 1-10: Informational & Planner Grounding
  it("1. identifies SEND_SAMPLE as next step when sample not sent", () => {
    const steps = planForOrder(baseFacts());
    expect(steps[0]?.id).toBe("SEND_SAMPLE");
  });
  it("2. identifies waiting for buyer when sample is SENT", () => {
    const steps = planForOrder(baseFacts({ sampleStatus: "SENT" }));
    expect(steps[0]?.id).toBe("WAIT_SAMPLE");
  });
  it("3. identifies OPEN_VOTE after sample is approved", () => {
    const steps = planForOrder(baseFacts({ status: "SAMPLE_APPROVED", sampleStatus: "APPROVED" }));
    expect(steps[0]?.id).toBe("OPEN_VOTE");
  });
  it("4. identifies CLOSE_VOTE when vote is OPEN", () => {
    const steps = planForOrder(
      baseFacts(
        { status: "VOTING", sampleStatus: "APPROVED" },
        {
          status: "OPEN",
          quorumPct: 60,
          closesAt: new Date(Date.now() + 86400_000).toISOString(),
          yes: 2,
          no: 0,
          abstain: 0,
          quorumRequired: 2,
          quorumMet: true,
          passed: true,
          reason: "OPEN",
        },
      ),
    );
    expect(steps[0]?.id).toBe("CLOSE_VOTE");
  });
  it("5. identifies ALLOCATE after vote passes", () => {
    const steps = planForOrder(baseFacts({ status: "VOTE_PASSED", sampleStatus: "APPROVED" }));
    expect(steps[0]?.id).toBe("ALLOCATE");
  });
  it("6. extracts explicit order codes like ORD-1004", () => {
    expect(extractOrderCode("What is the status of ORD-1004?")).toBe("ORD-1004");
  });
  it("7. extracts 4-digit order numbers like 1003", () => {
    expect(extractOrderCode("Explain order 1003 to me")).toBe("ORD-1003");
  });
  it("8. does NOT misparse English word 'order' as ORD-ER", () => {
    expect(extractOrderCode("Any new order has come?")).toBeNull();
  });
  it("9. recognizes informational questions with isQuestion", () => {
    expect(isQuestion("What orders are pending?")).toBe(true);
  });
  it("10. recognizes 'How much money have I earned?' as question, not PAYOUT", () => {
    expect(isQuestion("How much money have I earned?")).toBe(true);
  });

  // 11-20: Action Execution Intent Parsing
  it("11. parses SEND_SAMPLE action", () => {
    expect(parseAction("Send sample batch for ORD-1001")).toBe("SEND_SAMPLE");
  });
  it("12. parses OPEN_VOTE action", () => {
    expect(parseAction("Open the vote for ORD-1001")).toBe("OPEN_VOTE");
  });
  it("13. parses CLOSE_VOTE action", () => {
    expect(parseAction("Close vote on ORD-1002")).toBe("CLOSE_VOTE");
  });
  it("14. parses ALLOCATE action", () => {
    expect(parseAction("Allocate work evenly for ORD-1002")).toBe("ALLOCATE");
  });
  it("15. parses PAYOUT action", () => {
    expect(parseAction("Release payout for ORD-1003")).toBe("PAYOUT");
  });
  it("16. detects 'Any new order has come?' check-order intent", () => {
    expect(isCheckNewOrderQuery("Any new order has come?")).toBe(true);
  });
  it("17. parses 'Transfer 5 units to Prajwal' handoff intent", () => {
    expect(parseTransferIntent("Transfer 5 units to Prajwal")).toEqual({ units: 5, targetName: "Prajwal" });
  });
  it("18. parses 'Vote yes' member voice intent", () => {
    expect(parseVoteIntent("Vote yes")).toBe("YES");
  });
  it("19. parses 'Log 3 units' member production intent", () => {
    expect(parseLogUnitsIntent("Log 3 units")).toBe(3);
  });
  it("20. resolves navigation intent 'Open payouts' for LEADER", () => {
    const nav = parseNavigationWithRoleCheck("Open payouts", "LEADER");
    expect(nav).toMatchObject({ status: "ok", target: { actionId: "open_payouts", labelKey: "nav.leader.payouts", path: "/leader/payouts" } });
  });

  // 21-25: Multilingual & Voice Intent Tests
  it("21. detects Hindi Devanagari input", () => {
    expect(detectInputLanguage("मेरा भुगतान दिखाओ", "en")).toBe("hi");
  });
  it("22. detects Kannada script input", () => {
    expect(detectInputLanguage("ನನ್ನ ಪಾವತಿ ತೋರಿಸಿ", "en")).toBe("kn");
  });
  it("23. detects Hinglish input", () => {
    expect(detectInputLanguage("mera khata dikhao", "en")).toBe("hi");
  });
  it("24. detects Kanglish input", () => {
    expect(detectInputLanguage("nanna kelasa torisu", "en")).toBe("kn");
  });
  it("25. parses Hindi/Kannada transfer intent ('Prajwal ko 4 unit bhejo')", () => {
    expect(parseTransferIntent("Prajwal ko 4 unit bhejo")).toEqual({ units: 4, targetName: "Prajwal" });
  });

  // 26-30: Security & Hallucination Guard Tests
  it("26. blocks MEMBER from navigating to Leader portal", () => {
    const nav = parseNavigationWithRoleCheck("Open leader dashboard", "MEMBER");
    expect(nav?.status).toBe("forbidden");
  });
  it("27. blocks BUYER from navigating to Leader payouts", () => {
    const nav = parseNavigationWithRoleCheck("Open payouts", "BUYER");
    expect(nav?.status).toBe("forbidden");
  });
  it("28. detects hallucinated rupee amounts not present in facts", () => {
    expect(hasUnsupportedAmount("You earned ₹99,999 today.", "Paid so far: ₹1,000.")).toBe(true);
  });
  it("29. allows grounded rupee amounts that exist in facts", () => {
    expect(hasUnsupportedAmount("Paid so far is ₹1,000.", "Paid so far: ₹1,000.")).toBe(false);
  });
  it("30. returns unclear for ambiguous navigation instead of guessing", () => {
    const nav = parseNavigationWithRoleCheck("Open something random xyz", "MEMBER");
    expect(nav).toEqual({ status: "unclear" });
  });
});
