import type { GroupFacts, GroupOrderFacts } from "./tools";
import { rupeeShort } from "./format";

/**
 * Deterministic strategy. The companion should still give a ranked plan when the
 * model is missing, slow or wrong — so the tactics are derived from the records
 * with plain rules, and the model only explains them in its own words.
 *
 * Order of thinking: unlock money already earned, protect a deadline that can
 * still be saved, then find the next order.
 */
export type Tactic = {
  id: string;
  titleKey: string;
  whyKey: string;
  whyParams: Record<string, string | number>;
  urgency: "now" | "soon" | "later";
};

const RANK: Record<Tactic["urgency"], number> = { now: 0, soon: 1, later: 2 };

export function buildTactics(facts: GroupFacts, limit = 3): Tactic[] {
  const tactics: Tactic[] = [];
  const open = facts.orders.filter((order) => order.status !== "CLOSED" && order.status !== "VOTE_REJECTED");

  // 1. A dispute freezes everything on that order until a person decides.
  for (const order of open.filter((row) => row.openDisputes > 0)) {
    tactics.push({
      id: `dispute:${order.code}`,
      titleKey: "agent.tactic.dispute.title",
      whyKey: "agent.tactic.dispute.why",
      whyParams: { code: order.code },
      urgency: "now",
    });
  }

  // 2. Money already earned but not released is the most expensive thing to leave.
  for (const order of open.filter(isMoneyWaiting)) {
    tactics.push({
      id: `payout:${order.code}`,
      titleKey: "agent.tactic.releasePayout.title",
      whyKey: "agent.tactic.releasePayout.why",
      whyParams: { code: order.code, amount: rupeeShort(order.pricePaise) },
      urgency: "now",
    });
  }

  // 3. A vote that closes without quorum wastes the whole round.
  for (const order of open.filter(isQuorumAtRisk)) {
    tactics.push({
      id: `quorum:${order.code}`,
      titleKey: "agent.tactic.chaseQuorum.title",
      whyKey: "agent.tactic.chaseQuorum.why",
      whyParams: {
        code: order.code,
        hours: Math.max(0, order.vote?.closesInHours ?? 0),
        cast: order.vote?.cast ?? 0,
        required: order.vote?.required ?? 0,
      },
      urgency: "now",
    });
  }

  // 4. Overdue work is a delivery penalty waiting to happen.
  for (const order of open.filter((row) => row.daysToDue < 0 && row.status !== "DELIVERED")) {
    tactics.push({
      id: `overdue:${order.code}`,
      titleKey: "agent.tactic.overdue.title",
      whyKey: "agent.tactic.overdue.why",
      whyParams: { code: order.code, days: Math.abs(order.daysToDue) },
      urgency: "now",
    });
  }

  // 5. Quorum is already there: closing now is free progress.
  for (const order of open.filter(isQuorumReady)) {
    tactics.push({
      id: `close:${order.code}`,
      titleKey: "agent.tactic.closeVote.title",
      whyKey: "agent.tactic.closeVote.why",
      whyParams: { code: order.code, cast: order.vote?.cast ?? 0, required: order.vote?.required ?? 0 },
      urgency: "soon",
    });
  }

  // 6. A deadline inside three days needs the group's attention today.
  for (const order of open.filter((row) => row.daysToDue >= 0 && row.daysToDue <= 3 && row.status !== "DELIVERED")) {
    tactics.push({
      id: `due:${order.code}`,
      titleKey: "agent.tactic.deliverSoon.title",
      whyKey: "agent.tactic.deliverSoon.why",
      whyParams: { code: order.code, days: order.daysToDue },
      urgency: "soon",
    });
  }

  // 7. Production has an order but nobody has logged a single unit: the work
  // has not actually started, and the deadline is the one thing that cannot move.
  for (const order of open.filter((row) => row.status === "IN_PRODUCTION" && row.verifiedUnits === 0)) {
    tactics.push({
      id: `start:${order.code}`,
      titleKey: "agent.tactic.startProduction.title",
      whyKey: "agent.tactic.startProduction.why",
      whyParams: { code: order.code, units: order.units, days: Math.max(0, order.daysToDue) },
      urgency: "soon",
    });
  }

  // 8. Everything is sewn but the buyer is still waiting for the delivery.
  for (const order of open.filter(
    (row) => row.status === "IN_PRODUCTION" && row.units > 0 && row.verifiedUnits >= row.units,
  )) {
    tactics.push({
      id: `ready:${order.code}`,
      titleKey: "agent.tactic.ready.title",
      whyKey: "agent.tactic.ready.why",
      whyParams: { code: order.code },
      urgency: "soon",
    });
  }

  // 9. A buyer who already paid is the cheapest new order to win.
  const paidOrder = facts.orders.find((order) => order.payout?.status === "PAID");
  if (paidOrder && open.length <= 2) {
    tactics.push({
      id: `repeat:${paidOrder.code}`,
      titleKey: "agent.tactic.repeatBuyer.title",
      whyKey: "agent.tactic.repeatBuyer.why",
      whyParams: { buyer: paidOrder.buyerOrg, amount: rupeeShort(paidOrder.pricePaise) },
      urgency: "later",
    });
  }

  // 10. An empty pipeline is not a rest day; it is the week to quote.
  if (open.length === 0) {
    tactics.push({
      id: "findWork",
      titleKey: "agent.tactic.findWork.title",
      whyKey: "agent.tactic.findWork.why",
      whyParams: { paid: rupeeShort(facts.money.payoutPaidPaise) },
      urgency: "now",
    });
  }

  // 11. Plain cash picture, always last, always true.
  tactics.push({
    id: "cashflow",
    titleKey: "agent.tactic.cashflow.title",
    whyKey: "agent.tactic.cashflow.why",
    whyParams: {
      received: rupeeShort(facts.money.receivedPaise),
      pending: rupeeShort(facts.money.payoutPendingPaise),
      blocked: rupeeShort(facts.money.blockedPaise),
      members: facts.shg.activeMembers,
    },
    urgency: "later",
  });

  const seen = new Set<string>();
  return tactics
    .map((tactic, index) => ({ tactic, index }))
    .filter(({ tactic }) => {
      if (seen.has(tactic.titleKey)) return false;
      seen.add(tactic.titleKey);
      return true;
    })
    .sort((a, b) => RANK[a.tactic.urgency] - RANK[b.tactic.urgency] || a.index - b.index)
    .slice(0, limit)
    .map(({ tactic }) => tactic);
}

/** Money is stuck: delivered, gate clear, but no successful payout. */
function isMoneyWaiting(order: GroupOrderFacts): boolean {
  if (order.status !== "DELIVERED" && order.status !== "PAYOUT_READY") return false;
  return !order.payout || order.payout.status === "FAILED";
}

/** The vote is open, quorum is short and it closes within a day. */
function isQuorumAtRisk(order: GroupOrderFacts): boolean {
  if (!order.vote || order.vote.status !== "OPEN") return false;
  return order.vote.cast < order.vote.required && order.vote.closesInHours <= 24;
}

/** The vote is open and the quorum is already sufficient. */
function isQuorumReady(order: GroupOrderFacts): boolean {
  if (!order.vote || order.vote.status !== "OPEN") return false;
  return order.vote.cast >= order.vote.required && order.vote.closesInHours > 0;
}

/** The same tactics in plain text, for the model and for the fallback answer. */
export function tacticsToText(tactics: Tactic[], translate: (key: string, vars?: Record<string, string | number>) => string): string {
  if (tactics.length === 0) return "";
  return tactics
    .map(
      (tactic, index) =>
        // Titles carry the same placeholders as their reasons ({code}, {units}, …).
        `${index + 1}. ${translate(tactic.titleKey, tactic.whyParams)} — ${translate(tactic.whyKey, tactic.whyParams)}`,
    )
    .join("\n");
}
