import { describe, expect, it } from "vitest";
import { planForOrder, type AgentStep } from "@/lib/agent/planner";
import type { OrderFacts } from "@/lib/agent/tools";

function facts(overrides: Partial<OrderFacts> = {}): OrderFacts {
  const base: OrderFacts = {
    order: {
      id: "o1",
      code: "ORD-1",
      title: "Test order",
      status: "SAMPLE_APPROVED",
      units: 120,
      unitLabel: "pieces",
      pricePaise: 2625000,
      totalPaise: 2756250,
      transportPaise: 0,
      sampleStatus: "APPROVED",
      buyerOrg: "Buyer",
      requiresTwoThirds: false,
      dueAt: "2026-12-20",
      buyerApprovedDeliveryAt: null,
    },
    quote: { materialPaise: 1200000, labourPaise: 900000, transportPaise: 0, marginPaise: 525000, feePaise: 131250 },
    vote: null,
    allocations: [],
    activeMembers: 12,
    verifiedUnits: 0,
    handoffs: [],
    invoice: { advancePaise: 0, balancePaise: 2756250, status: "DRAFT" },
    payouts: [],
    paySlipCount: 0,
    disputes: [],
    ledger: [],
    gate: { votePassed: false, deliveryApproved: false, blockers: ["vote", "delivery"] },
  };
  return { ...base, ...overrides, order: { ...base.order, ...(overrides.order ?? {}) } };
}

function ids(steps: AgentStep[]): string[] {
  return steps.map((step) => step.id);
}

describe("agent plan", () => {
  it("opens the vote once the sample is approved", () => {
    const plan = planForOrder(facts());
    expect(ids(plan)).toEqual(["OPEN_VOTE"]);
    expect(plan[0]?.kind).toBe("do");
  });

  it("sends the sample before waiting on the buyer", () => {
    const notSent = planForOrder(
      facts({ order: { status: "SAMPLE_PENDING", sampleStatus: "NOT_SENT" } as OrderFacts["order"] }),
    );
    expect(ids(notSent)).toEqual(["SEND_SAMPLE"]);
    expect(notSent[0]?.kind).toBe("do");

    const sent = planForOrder(
      facts({ order: { status: "SAMPLE_PENDING", sampleStatus: "SENT" } as OrderFacts["order"] }),
    );
    expect(ids(sent)).toEqual(["WAIT_SAMPLE"]);
  });

  it("waits for quorum below the threshold and closes it above", () => {
    const below = planForOrder(
      facts({
        order: { status: "VOTING" } as OrderFacts["order"],
        vote: {
          status: "OPEN",
          quorumPct: 60,
          closesAt: "2026-12-02",
          yes: 3,
          no: 1,
          abstain: 0,
          quorumRequired: 8,
          quorumMet: false,
          passed: false,
          reason: "REJECTED_NO_QUORUM",
        },
      }),
    );
    expect(ids(below)).toEqual(["WAIT_QUORUM"]);
    expect(below[0]?.kind).toBe("wait");

    const above = planForOrder(
      facts({
        order: { status: "VOTING" } as OrderFacts["order"],
        vote: {
          status: "OPEN",
          quorumPct: 60,
          closesAt: "2026-12-02",
          yes: 6,
          no: 2,
          abstain: 0,
          quorumRequired: 8,
          quorumMet: true,
          passed: true,
          reason: "PASSED",
        },
      }),
    );
    expect(ids(above)).toEqual(["CLOSE_VOTE"]);
    expect(above[0]?.kind).toBe("do");
  });

  it("allocates after a passed vote", () => {
    const plan = planForOrder(facts({ order: { status: "VOTE_PASSED" } as OrderFacts["order"] }));
    expect(ids(plan)).toEqual(["ALLOCATE"]);
  });

  it("waits until units are verified before marking the work ready", () => {
    const plan = planForOrder(facts({ order: { status: "IN_PRODUCTION" } as OrderFacts["order"], verifiedUnits: 40 }));
    expect(ids(plan)).toEqual(["READY"]);
    expect(plan[0]?.kind).toBe("wait");
  });

  it("links to the order once every unit is ready for delivery", () => {
    const plan = planForOrder(facts({ order: { status: "IN_PRODUCTION" } as OrderFacts["order"], verifiedUnits: 120 }));
    expect(ids(plan)).toEqual(["READY"]);
    expect(plan[0]?.kind).toBe("link");
    expect(plan[0]?.titleKey).toBe("agent.step.ready.title");
  });

  it("only offers the payout when the gate is clear", () => {
    const blocked = planForOrder(
      facts({ order: { status: "DELIVERED" } as OrderFacts["order"], gate: { votePassed: true, deliveryApproved: false, blockers: ["delivery"] } }),
    );
    expect(blocked[0]?.kind).toBe("wait");
    expect(blocked[0]?.titleKey).toBe("agent.step.payoutBlocked.title");

    const ready = planForOrder(
      facts({
        order: { status: "DELIVERED" } as OrderFacts["order"],
        gate: { votePassed: true, deliveryApproved: true, blockers: [] },
      }),
    );
    expect(ready[0]?.id).toBe("PAYOUT");
    expect(ready[0]?.kind).toBe("money");
  });

  it("does not offer a second payout once one exists", () => {
    const plan = planForOrder(
      facts({
        order: { status: "DELIVERED" } as OrderFacts["order"],
        gate: { votePassed: true, deliveryApproved: true, blockers: [] },
        payouts: [{ status: "PROCESSING", attempts: 1, amountPaise: 2625000 }],
      }),
    );
    expect(plan[0]?.id).toBe("PAYOUT_SENT");
    expect(plan[0]?.kind).toBe("wait");
  });

  it("puts an open dispute first", () => {
    const plan = planForOrder(
      facts({
        disputes: [{ status: "LEADER_BUYER_WINDOW", reason: "Short count", deadlineAt: "2026-12-03" }],
      }),
    );
    expect(ids(plan)[0]).toBe("ESCALATE");
  });

  it("has nothing to run on a closed order", () => {
    const plan = planForOrder(
      facts({ order: { status: "CLOSED" } as OrderFacts["order"], gate: { votePassed: true, deliveryApproved: true, blockers: [] } }),
    );
    expect(ids(plan)).toEqual(["DONE"]);
  });
});
