import { db } from "../db";
import { rupee } from "./format";
import { evaluatePayoutGate } from "../services/money";
import { tallyVote } from "../vote";
import type { BallotChoice } from "../types";

/**
 * Read-only tools for the agent. Everything here only SELECTs: the agent reads a
 * record first, builds a plan, and any write happens later through a named
 * service call with the same role, PIN and approval gates as the UI.
 */
export type OrderFacts = {
  order: {
    id: string;
    code: string;
    title: string;
    status: string;
    units: number;
    unitLabel: string;
    pricePaise: number;
    totalPaise: number;
    transportPaise: number;
    sampleStatus: string;
    buyerOrg: string;
    requiresTwoThirds: boolean;
    dueAt: string;
    buyerApprovedDeliveryAt: string | null;
  };
  quote: {
    materialPaise: number;
    labourPaise: number;
    transportPaise: number;
    marginPaise: number;
    feePaise: number;
  } | null;
  vote: {
    status: string;
    quorumPct: number;
    closesAt: string;
    yes: number;
    no: number;
    abstain: number;
    quorumRequired: number;
    quorumMet: boolean;
    passed: boolean;
    reason: string;
  } | null;
  allocations: { memberName: string; units: number; why: string }[];
  activeMembers: number;
  verifiedUnits: number;
  handoffs: { status: string; units: number }[];
  invoice: { advancePaise: number; balancePaise: number; status: string } | null;
  payouts: { status: string; attempts: number; amountPaise: number }[];
  paySlipCount: number;
  disputes: { status: string; reason: string; deadlineAt: string }[];
  ledger: { kind: string; amountPaise: number; memo: string }[];
  gate: { votePassed: boolean; deliveryApproved: boolean; blockers: string[] };
};

export async function readOrderFacts(query: string, shgId: string): Promise<OrderFacts | null> {
  const cleaned = query.trim().toUpperCase();
  if (!cleaned) return null;

  const order = await db.order.findFirst({
    where: {
      shgId,
      OR: [{ code: cleaned }, { id: query.trim() }],
    },
    include: {
      buyer: true,
      quote: true,
      vote: { include: { ballots: true } },
      allocations: { include: { member: true } },
      handoffs: true,
      taskUpdates: true,
      invoice: true,
      payouts: { orderBy: { createdAt: "desc" } },
      paySlips: true,
      disputes: { orderBy: { openedAt: "desc" } },
      ledgerEvents: { orderBy: { id: "desc" }, take: 8 },
      shg: { include: { members: { where: { active: true } } } },
    },
  });
  if (!order) return null;

  const counts: Record<BallotChoice, number> = { YES: 0, NO: 0, ABSTAIN: 0 };
  for (const ballot of order.vote?.ballots ?? []) {
    const choice = ballot.choice as BallotChoice;
    if (choice in counts) counts[choice] += 1;
  }
  const tally = order.vote
    ? tallyVote({
        activeMembers: order.shg.activeMembers || order.shg.members.length,
        quorumPct: order.vote.quorumPct,
        requiresTwoThirds: order.vote.requiresTwoThirds,
        counts,
      })
    : null;

  return {
    order: {
      id: order.id,
      code: order.code,
      title: order.title,
      status: order.status,
      units: order.units,
      unitLabel: order.unitLabel,
      pricePaise: order.pricePaise,
      totalPaise: order.totalPaise,
      transportPaise: order.transportPaise,
      sampleStatus: order.sampleStatus,
      buyerOrg: order.buyer.org,
      requiresTwoThirds: order.requiresTwoThirds,
      dueAt: order.dueAt.toISOString().slice(0, 10),
      buyerApprovedDeliveryAt: order.buyerApprovedDeliveryAt?.toISOString().slice(0, 10) ?? null,
    },
    quote: order.quote
      ? {
          materialPaise: order.quote.materialPaise,
          labourPaise: order.quote.labourPaise,
          transportPaise: order.quote.transportPaise,
          marginPaise: order.quote.marginPaise,
          feePaise: order.quote.feePaise,
        }
      : null,
    vote:
      tally && order.vote
        ? {
            status: order.vote.status,
            quorumPct: order.vote.quorumPct,
            closesAt: order.vote.closesAt.toISOString(),
            yes: tally.yes,
            no: tally.no,
            abstain: tally.abstain,
            quorumRequired: tally.quorumRequired,
            quorumMet: tally.quorumMet,
            passed: tally.passed,
            reason: tally.reason,
          }
        : null,
    allocations: order.allocations.map((row) => ({
      memberName: row.member.name,
      units: row.units,
      why: row.why,
    })),
    activeMembers: order.shg.activeMembers || order.shg.members.length,
    verifiedUnits: order.taskUpdates.reduce((sum, row) => sum + row.units, 0),
    handoffs: order.handoffs.map((row) => ({ status: row.status, units: row.units })),
    invoice: order.invoice
      ? {
          advancePaise: order.invoice.advancePaise,
          balancePaise: order.invoice.balancePaise,
          status: order.invoice.status,
        }
      : null,
    payouts: order.payouts.map((row) => ({ status: row.status, attempts: row.attempts, amountPaise: row.amountPaise })),
    paySlipCount: order.paySlips.length,
    disputes: order.disputes.map((row) => ({
      status: row.status,
      reason: row.reason,
      deadlineAt: row.deadlineAt.toISOString().slice(0, 10),
    })),
    ledger: order.ledgerEvents.map((row) => ({ kind: row.kind, amountPaise: row.amountPaise, memo: row.memo })),
    gate: (() => {
      const gate = evaluatePayoutGate({
        voteStatus: order.vote?.status ?? null,
        buyerApprovedDeliveryAt: order.buyerApprovedDeliveryAt,
        pinVerified: true,
      });
      return {
        votePassed: gate.votePassed,
        deliveryApproved: gate.deliveryApproved,
        blockers: gate.blockers,
      };
    })(),
  };
}

/** Plain-text facts handed to the model. Amounts are read from the ledger. */
export function factsToText(facts: OrderFacts): string {
  const inr = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rupee = (paise: number) => `₹${inr.format(paise / 100)}`;
  return [
    `Order ${facts.order.code} "${facts.order.title}" for ${facts.order.buyerOrg}.`,
    `Status: ${facts.order.status}. Sample: ${facts.order.sampleStatus}. Units: ${facts.order.units} ${facts.order.unitLabel}. Due ${facts.order.dueAt}.`,
    `Price ${rupee(facts.order.pricePaise)}, invoice total ${rupee(facts.order.totalPaise)} (platform fee included separately).`,
    facts.quote
      ? `Cost lines: material ${rupee(facts.quote.materialPaise)}, labour ${rupee(facts.quote.labourPaise)}, transport ${rupee(facts.quote.transportPaise)}, margin ${rupee(facts.quote.marginPaise)}, fee ${rupee(facts.quote.feePaise)}.`
      : "No quote yet.",
    // A decided vote has no quorum left to chase. Printing "quorum not met"
    // beside a passed vote made the model invent a vote that still needed
    // closing, so only an open vote is described as one.
    facts.vote
      ? facts.vote.status === "OPEN"
        ? `Vote: OPEN. ${facts.vote.yes} yes, ${facts.vote.no} no, ${facts.vote.abstain} abstain. Quorum required ${facts.vote.quorumRequired} of ${facts.activeMembers} members, ${facts.vote.quorumMet ? "met" : "not met"}.`
        : `Vote: ${facts.vote.status}, already decided — there is no vote left to run or close. Tally ${facts.vote.yes} yes, ${facts.vote.no} no, ${facts.vote.abstain} abstain.`
      : "No vote opened yet.",
    `Allocations: ${facts.allocations.length || "none"}. Verified units: ${facts.verifiedUnits} of ${facts.order.units}.`,
    facts.invoice ? `Invoice: advance ${rupee(facts.invoice.advancePaise)}, balance ${rupee(facts.invoice.balancePaise)}, status ${facts.invoice.status}.` : "No invoice.",
    `Payouts: ${facts.payouts.length === 0 ? "none" : facts.payouts.map((row) => `${row.status} (${row.attempts} attempt)`).join(", ")}. Pay slips: ${facts.paySlipCount}.`,
    facts.disputes.length > 0 ? `Disputes: ${facts.disputes.map((row) => `${row.status} — ${row.reason}`).join("; ")}.` : "No disputes.",
    `Payout gate blockers: ${facts.gate.blockers.length === 0 ? "none" : facts.gate.blockers.join(", ")}.`,
    `Recent ledger: ${facts.ledger.map((row) => `${row.kind} ${rupee(row.amountPaise)}`).join("; ") || "empty"}.`,
  ].join("\n");
}

/** Even split across active members, used by the agent's allocation step. */
export function suggestAllocation(
  members: { id: string; name: string }[],
  units: number,
): { memberId: string; units: number; why: string }[] {
  if (members.length === 0 || units <= 0) return [];
  const per = Math.floor(units / members.length);
  const remainder = units - per * members.length;
  return members
    .map((member, index) => ({
      memberId: member.id,
      units: per + (index < remainder ? 1 : 0),
      why: "Even split suggested by the agent; confirmed by the leader",
    }))
    .filter((row) => row.units > 0);
}

/* ------------------------------------------------------------------------- *
 * Group-level facts. An order-only view cannot answer "what should I do this
 * week?", so the companion also reads the whole SHG: every open order, the
 * money sitting in it, the votes about to lapse and the disputes.
 * ------------------------------------------------------------------------- */

const FINISHED = new Set(["CLOSED", "VOTE_REJECTED"]);

export type GroupOrderFacts = {
  code: string;
  title: string;
  buyerOrg: string;
  status: string;
  units: number;
  unitLabel: string;
  dueAt: string;
  daysToDue: number;
  pricePaise: number;
  verifiedUnits: number;
  vote: { status: string; cast: number; required: number; closesInHours: number; passed: boolean } | null;
  payout: { status: string; amountPaise: number } | null;
  openDisputes: number;
};

export type GroupFacts = {
  today: string;
  shg: { code: string; name: string; village: string; activeMembers: number };
  counts: { total: number; open: number };
  orders: GroupOrderFacts[];
  /** Who actually buys: a single buyer is a business risk, not a detail. */
  buyers: { org: string; orders: number; paidOrders: number }[];
  /** Finished, paid work a new buyer can be shown as proof. */
  proof: { code: string; title: string; units: number; unitLabel: string; pricePaise: number }[];
  money: { receivedPaise: number; payoutPendingPaise: number; payoutPaidPaise: number; blockedPaise: number };
  paySlipCount: number;
  ledger: { kind: string; amountPaise: number; memo: string }[];
};

const DAY_MS = 86_400_000;

export async function readGroupFacts(shgId: string): Promise<GroupFacts | null> {
  const shg = await db.shg.findUnique({
    where: { id: shgId },
    include: { members: { where: { active: true }, orderBy: { memberNo: "asc" } } },
  });
  if (!shg) return null;

  const activeMembers = shg.activeMembers || shg.members.length;
  const now = Date.now();

  const [orders, ledgerTotals, ledger, payouts, paySlipCount] = await Promise.all([
    db.order.findMany({
      where: { shgId },
      orderBy: [{ dueAt: "asc" }],
      include: {
        buyer: true,
        vote: { include: { ballots: true } },
        payouts: { orderBy: { createdAt: "desc" } },
        disputes: true,
        taskUpdates: true,
      },
    }),
    db.ledgerEvent.groupBy({ by: ["kind"], where: { shgId }, _sum: { amountPaise: true } }),
    db.ledgerEvent.findMany({ where: { shgId }, orderBy: { id: "desc" }, take: 6 }),
    db.payout.findMany({ where: { order: { shgId } } }),
    db.paySlip.count({ where: { order: { shgId } } }),
  ]);

  const receivedPaise = ledgerTotals
    .filter((row) => row.kind === "ADVANCE_RECEIVED" || row.kind === "BALANCE_RECEIVED")
    .reduce((sum, row) => sum + Math.max(0, row._sum.amountPaise ?? 0), 0);

  const payoutPendingPaise = payouts
    .filter((row) => row.status === "CREATED" || row.status === "PROCESSING")
    .reduce((sum, row) => sum + row.amountPaise, 0);
  const payoutPaidPaise = payouts
    .filter((row) => row.status === "PAID")
    .reduce((sum, row) => sum + row.amountPaise, 0);

  const mapped: GroupOrderFacts[] = orders.map((order) => {
    const counts: Record<BallotChoice, number> = { YES: 0, NO: 0, ABSTAIN: 0 };
    for (const ballot of order.vote?.ballots ?? []) {
      const choice = ballot.choice as BallotChoice;
      if (choice in counts) counts[choice] += 1;
    }
    const tally = order.vote
      ? tallyVote({
          activeMembers,
          quorumPct: order.vote.quorumPct,
          requiresTwoThirds: order.vote.requiresTwoThirds,
          counts,
        })
      : null;
    const latestPayout = order.payouts.find((row) => row.status !== "FAILED") ?? order.payouts[0] ?? null;
    return {
      code: order.code,
      title: order.title,
      buyerOrg: order.buyer.org,
      status: order.status,
      units: order.units,
      unitLabel: order.unitLabel,
      dueAt: order.dueAt.toISOString().slice(0, 10),
      daysToDue: Math.round((order.dueAt.getTime() - now) / DAY_MS),
      pricePaise: order.pricePaise,
      verifiedUnits: order.taskUpdates.reduce((sum, row) => sum + row.units, 0),
      vote:
        order.vote && tally
          ? {
              status: order.vote.status,
              cast: tally.yes + tally.no + tally.abstain,
              required: tally.quorumRequired,
              closesInHours: Math.round((order.vote.closesAt.getTime() - now) / 3_600_000),
              passed: tally.passed,
            }
          : null,
      payout: latestPayout ? { status: latestPayout.status, amountPaise: latestPayout.amountPaise } : null,
      openDisputes: order.disputes.filter((row) => row.status !== "RESOLVED").length,
    };
  });

  const blockedPaise = mapped
    .filter(
      (order) =>
        (order.status === "DELIVERED" || order.status === "PAYOUT_READY") &&
        (!order.payout || order.payout.status === "FAILED"),
    )
    .reduce((sum, order) => sum + order.pricePaise, 0);

  const buyerRows = new Map<string, { org: string; orders: number; paidOrders: number }>();
  for (const order of mapped) {
    const row = buyerRows.get(order.buyerOrg) ?? { org: order.buyerOrg, orders: 0, paidOrders: 0 };
    row.orders += 1;
    if (order.payout?.status === "PAID") row.paidOrders += 1;
    buyerRows.set(order.buyerOrg, row);
  }

  return {
    today: new Date(now).toISOString().slice(0, 10),
    shg: { code: shg.code, name: shg.name, village: shg.village, activeMembers },
    counts: { total: mapped.length, open: mapped.filter((order) => !FINISHED.has(order.status)).length },
    orders: mapped,
    buyers: [...buyerRows.values()].sort((a, b) => b.orders - a.orders),
    proof: mapped
      .filter((order) => order.payout?.status === "PAID")
      .map((order) => ({
        code: order.code,
        title: order.title,
        units: order.units,
        unitLabel: order.unitLabel,
        pricePaise: order.pricePaise,
      })),
    money: { receivedPaise, payoutPendingPaise, payoutPaidPaise, blockedPaise },
    paySlipCount,
    ledger: ledger.map((row) => ({ kind: row.kind, amountPaise: row.amountPaise, memo: row.memo })),
  };
}

/** Plain-text group facts for the model and for the rule-based fallback. */
export function groupFactsToText(facts: GroupFacts): string {
  const lines = [
    `GROUP: ${facts.shg.name} (${facts.shg.code}), ${facts.shg.village}. Active members: ${facts.shg.activeMembers}.`,
    `Today: ${facts.today}. Orders: ${facts.counts.total} in total, ${facts.counts.open} not finished.`,
    `MONEY: received from buyers ${rupee(facts.money.receivedPaise)}; payout pending ${rupee(
      facts.money.payoutPendingPaise,
    )}; payout already paid ${rupee(facts.money.payoutPaidPaise)}; earned but blocked ${rupee(
      facts.money.blockedPaise,
    )}. Pay slips: ${facts.paySlipCount}.`,
  ];

  lines.push(
    `BUYERS: ${
      facts.buyers.length === 0
        ? "none yet"
        : facts.buyers.map((row) => `${row.org} (${row.orders} order(s), ${row.paidOrders} paid)`).join("; ")
    }.`,
  );
  lines.push(
    `FINISHED WORK (proof for a new buyer): ${
      facts.proof.length === 0
        ? "nothing delivered and paid yet"
        : facts.proof
            .map((row) => `${row.code} "${row.title}", ${row.units} ${row.unitLabel}, ${rupee(row.pricePaise)}`)
            .join("; ")
    }.`,
  );
  lines.push(`CAPACITY: ${facts.shg.activeMembers} active members, ${facts.counts.open} order(s) still open.`);

  if (facts.orders.length === 0) {
    lines.push("ORDERS: none yet.");
  } else {
    lines.push("ORDERS:");
    for (const order of facts.orders) {
      const bits = [
        order.code,
        `"${order.title}" for ${order.buyerOrg}`,
        order.status,
        `${order.units} ${order.unitLabel}`,
        `due ${order.dueAt} (${order.daysToDue >= 0 ? `in ${order.daysToDue} day(s)` : `${Math.abs(order.daysToDue)} day(s) overdue`})`,
        `price ${rupee(order.pricePaise)}`,
        `units verified ${order.verifiedUnits}/${order.units}`,
      ];
      if (!order.vote) {
        bits.push("no vote opened");
      } else if (order.vote.status === "OPEN") {
        bits.push(
          `vote OPEN (${order.vote.cast} cast, ${order.vote.required} needed, closes in ${order.vote.closesInHours}h)`,
        );
      } else {
        bits.push(`vote ${order.vote.status}`);
      }
      bits.push(order.payout ? `payout ${order.payout.status} ${rupee(order.payout.amountPaise)}` : "no payout yet");
      if (order.openDisputes > 0) bits.push(`${order.openDisputes} open dispute(s)`);
      lines.push(`- ${bits.join(" | ")}`);
    }
  }

  lines.push(
    `RECENT LEDGER: ${
      facts.ledger.map((row) => `${row.kind} ${rupee(row.amountPaise)}`).join("; ") || "empty"
    }.`,
  );
  return lines.join("\n");
}
