import { describe, expect, it } from "vitest";
import { formatPaise, formatRupees, rupeesToPaise } from "@/lib/money";
import { computeQuote, splitAdvanceBalance } from "@/lib/quote";
import { computePayableUnits, computePaySlip } from "@/lib/handoff";
import { tallyVote } from "@/lib/vote";
import { evaluatePayoutGate } from "@/lib/services/money";
import { billBalances, billFromQuote, paySlipRows } from "@/lib/bill";

describe("money", () => {
  it("formats with Indian digit grouping", () => {
    expect(formatRupees(12345650)).toBe("₹1,23,456.50");
    expect(formatRupees(5000000)).toBe("₹50,000.00");
    expect(formatPaise(0)).toBe("0.00");
  });

  it("parses rupee input into integer paise", () => {
    expect(rupeesToPaise("1,20,000.50")).toBe(12000050);
    expect(rupeesToPaise("9000")).toBe(900000);
    expect(() => rupeesToPaise("-5")).toThrow();
  });
});

describe("quote engine", () => {
  it("takes the margin as a percentage of price", () => {
    const quote = computeQuote({ materialPaise: 1200000, labourPaise: 900000, marginPct: 20, feePct: 5 });
    expect(quote.pricePaise).toBe(2625000);
    expect(quote.marginPaise).toBe(525000); // 20% of the price, not of cost
    expect(quote.marginPaise * 5).toBe(quote.pricePaise);
  });

  it("adds the platform fee on top without touching member pay", () => {
    const quote = computeQuote({ materialPaise: 100000, labourPaise: 800000, marginPct: 20, feePct: 5 });
    expect(quote.totalPaise).toBe(quote.pricePaise + quote.feePaise);
    const memberBudget = 800000; // labour budget is unchanged by the fee
    expect(quote.feePaise).toBeGreaterThan(0);
    expect(quote.totalPaise - quote.feePaise - quote.materialPaise).toBeGreaterThanOrEqual(memberBudget);
  });

  it("splits the advance between 30 and 50 percent only", () => {
    const { advancePaise, balancePaise } = splitAdvanceBalance(1000000, 30);
    expect(advancePaise).toBe(300000);
    expect(advancePaise + balancePaise).toBe(1000000);
    expect(() => splitAdvanceBalance(1000000, 20)).toThrow();
    expect(() => splitAdvanceBalance(1000000, 60)).toThrow();
  });
});

describe("vote engine", () => {
  const base = { activeMembers: 12, quorumPct: 60, requiresTwoThirds: false };

  it("passes with quorum and a simple majority of votes cast", () => {
    const tally = tallyVote({ ...base, counts: { YES: 5, NO: 3, ABSTAIN: 0 } });
    expect(tally.quorumRequired).toBe(8); // ceil(12 * 0.6)
    expect(tally.quorumMet).toBe(true);
    expect(tally.passed).toBe(true);
    expect(tally.reason).toBe("PASSED");
  });

  it("fails without quorum even if everyone who voted said yes", () => {
    const tally = tallyVote({ ...base, counts: { YES: 4, NO: 0, ABSTAIN: 0 } });
    expect(tally.quorumMet).toBe(false);
    expect(tally.passed).toBe(false);
    expect(tally.reason).toBe("REJECTED_NO_QUORUM");
  });

  it("counts silence as abstain, never as yes", () => {
    const tally = tallyVote({ ...base, counts: { YES: 2, NO: 0, ABSTAIN: 6 } });
    expect(tally.votesCast).toBe(8);
    expect(tally.quorumMet).toBe(true);
    expect(tally.passed).toBe(true); // majority of votes cast: 2 yes, 0 no
    expect(tally.abstain).toBe(6);
  });

  it("needs two thirds above the value limit", () => {
    expect(tallyVote({ ...base, requiresTwoThirds: true, counts: { YES: 5, NO: 3, ABSTAIN: 0 } }).passed).toBe(false);
    expect(tallyVote({ ...base, requiresTwoThirds: true, counts: { YES: 6, NO: 3, ABSTAIN: 0 } }).passed).toBe(true);
  });

  it("rejects when nobody voted", () => {
    expect(tallyVote({ ...base, counts: { YES: 0, NO: 0, ABSTAIN: 0 } }).reason).toBe("NO_BALLOTS");
  });
});

describe("hand-off units and pay", () => {
  const taskUpdates = [
    { memberId: "a", units: 20 },
    { memberId: "b", units: 10 },
  ];

  it("moves credit only after verification", () => {
    const requested = computePayableUnits({
      taskUpdates,
      handoffs: [{ id: "h1", fromMemberId: "a", toMemberId: "b", units: 5, status: "REQUESTED" }],
    });
    expect(requested.a).toBe(20);
    expect(requested.b).toBe(10);
  });

  it("never deducts a shared unit twice", () => {
    const handoff = { id: "h1", fromMemberId: "a", toMemberId: "b", units: 5, status: "VERIFIED" };
    const once = computePayableUnits({ taskUpdates, handoffs: [handoff] });
    const twice = computePayableUnits({ taskUpdates, handoffs: [handoff, { ...handoff }] });
    expect(once.a).toBe(15);
    expect(once.b).toBe(15);
    expect(twice).toEqual(once);
    expect((twice.a ?? 0) + (twice.b ?? 0)).toBe(30);
  });

  it("clamps a hand-off to the units the member actually has", () => {
    const units = computePayableUnits({
      taskUpdates,
      handoffs: [{ id: "h2", fromMemberId: "b", toMemberId: "a", units: 50, status: "VERIFIED" }],
    });
    expect(units.b).toBe(0);
    expect(units.a).toBe(30);
  });

  it("pays integer paise per verified unit", () => {
    expect(computePaySlip({ units: 20, ratePaise: 4000 })).toBe(80000);
    expect(() => computePaySlip({ units: 1.5, ratePaise: 4000 })).toThrow();
  });
});

describe("payout gate", () => {
  it("blocks without a passed vote", () => {
    const gate = evaluatePayoutGate({ voteStatus: "OPEN", buyerApprovedDeliveryAt: new Date(), pinVerified: true });
    expect(gate.blockers).toContain("vote");
  });

  it("blocks without delivery approval", () => {
    const gate = evaluatePayoutGate({ voteStatus: "PASSED", buyerApprovedDeliveryAt: null, pinVerified: true });
    expect(gate.blockers).toContain("delivery");
  });

  it("allows only with vote, delivery and the leader PIN", () => {
    const gate = evaluatePayoutGate({
      voteStatus: "PASSED",
      buyerApprovedDeliveryAt: new Date("2026-11-01"),
      pinVerified: true,
    });
    expect(gate.blockers).toEqual([]);
  });

  it("records the PIN as a blocker when it was not verified", () => {
    const gate = evaluatePayoutGate({ voteStatus: "PASSED", buyerApprovedDeliveryAt: new Date(), pinVerified: false });
    expect(gate.blockers).toEqual(["pin"]);
  });
});

describe("bill lines", () => {
  const quote = computeQuote({
    materialPaise: 100000,
    labourPaise: 50000,
    transportPaise: 25000,
    marginPct: 20,
    feePct: 5,
  });

  it("adds transportation before the margin is taken", () => {
    expect(quote.costPaise).toBe(175000);
    expect(quote.pricePaise).toBe(218750);
    expect(quote.marginPaise).toBe(43750);
  });

  it("shows product, materials, transport and fee adding up to the total", () => {
    const lines = billFromQuote(quote);
    expect(lines.productPaise).toBe(93750); // labour + margin
    expect(lines.materialPaise).toBe(100000);
    expect(lines.transportPaise).toBe(25000);
    expect(billBalances(lines)).toBe(true);
    expect(lines.productPaise + lines.materialPaise + lines.transportPaise).toBe(lines.pricePaise);
  });

  it("never lets pay slips exceed the labour budget", () => {
    const rows = paySlipRows({ a: 10, b: 5 }, 750000, 150);
    expect(rows.find((row) => row.memberId === "a")?.amountPaise).toBe(50000);
    expect(rows.reduce((sum, row) => sum + row.amountPaise, 0)).toBeLessThanOrEqual(750000);
  });
});
