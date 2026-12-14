import { db } from "../db";
import { rupee } from "./format";

/**
 * Facts for a member's own record. Deliberately narrow: no other member, no
 * group totals, no buyer price, no ledger. Sakhi may only answer from this.
 */
export type MemberFacts = {
  name: string;
  shgName: string;
  village: string;
  allocations: {
    code: string;
    title: string;
    status: string;
    unitLabel: string;
    units: number;
    confirmed: number;
    remaining: number;
    ratePaise: number;
    dueAt: string;
  }[];
  paidPaise: number;
  pendingPaise: number;
  estimatedPaise: number;
};

export async function readMemberFacts(userId: string): Promise<MemberFacts | null> {
  const member = await db.member.findUnique({ where: { userId }, include: { shg: true } });
  if (!member) return null;

  const [allocations, updates, slips] = await Promise.all([
    db.allocation.findMany({
      where: { memberId: member.id, units: { gt: 0 } },
      include: { order: { include: { quote: true } } },
      orderBy: { createdAt: "desc" },
      take: 12,
    }),
    db.taskUpdate.findMany({ where: { memberId: member.id } }),
    db.paySlip.findMany({ where: { memberId: member.id } }),
  ]);

  const rows = allocations.map((allocation) => {
    const confirmed = updates
      .filter((row) => row.orderId === allocation.orderId)
      .reduce((sum, row) => sum + row.units, 0);
    return {
      code: allocation.order.code,
      title: allocation.order.title,
      status: allocation.order.status,
      unitLabel: allocation.order.unitLabel,
      units: allocation.units,
      confirmed,
      remaining: Math.max(0, allocation.units - confirmed),
      ratePaise: Math.floor((allocation.order.quote?.labourPaise ?? 0) / allocation.order.units),
      dueAt: allocation.order.dueAt.toISOString().slice(0, 10),
    };
  });

  return {
    name: member.name,
    shgName: member.shg.name,
    village: member.shg.village,
    allocations: rows,
    paidPaise: slips.filter((slip) => slip.status === "PAID").reduce((sum, slip) => sum + slip.amountPaise, 0),
    pendingPaise: slips.filter((slip) => slip.status !== "PAID").reduce((sum, slip) => sum + slip.amountPaise, 0),
    estimatedPaise: rows.reduce((sum, row) => sum + row.remaining * row.ratePaise, 0),
  };
}

export function memberFactsToText(facts: MemberFacts): string {
  const lines = [
    `MEMBER: ${facts.name}, SHG ${facts.shgName}, ${facts.village}.`,
    `PAY: already paid ${rupee(facts.paidPaise)}; pending pay slips ${rupee(facts.pendingPaise)}; estimated pay for the units still to confirm ${rupee(facts.estimatedPaise)}.`,
    facts.allocations.length === 0 ? "WORK: no allocation is assigned right now." : "WORK (her own allocations only):",
  ];
  for (const row of facts.allocations) {
    lines.push(
      `- ${row.code} "${row.title}": allocated ${row.units} ${row.unitLabel}, confirmed ${row.confirmed}, remaining ${row.remaining}, rate ${rupee(row.ratePaise)} per unit, status ${row.status}, due ${row.dueAt}.`,
    );
  }
  lines.push(
    "Do not reveal any other member, the group's total earnings, the buyer's price, material or labour cost lines, margins, the group ledger, or anything not listed here.",
  );
  return lines.join("\n");
}

/**
 * Facts for a buyer's own orders. No member names, pay slips, cost lines,
 * margins, group payouts or other buyers.
 */
export type BuyerFacts = {
  org: string;
  orders: {
    code: string;
    title: string;
    status: string;
    unitLabel: string;
    units: number;
    verifiedUnits: number;
    totalPaise: number;
    advancePaise: number;
    balancePaise: number;
    dueAt: string;
    sampleStatus: string;
    deliveryApproved: string | null;
  }[];
  openCount: number;
  awaitingSample: number;
  balanceDuePaise: number;
};

export async function readBuyerFacts(buyerId: string): Promise<BuyerFacts | null> {
  const buyer = await db.buyer.findUnique({ where: { id: buyerId } });
  if (!buyer) return null;

  const orders = await db.order.findMany({
    where: { buyerId },
    include: { invoice: true, taskUpdates: true },
    orderBy: { dueAt: "asc" },
    take: 12,
  });

  const rows = orders.map((order) => ({
    code: order.code,
    title: order.title,
    status: order.status,
    unitLabel: order.unitLabel,
    units: order.units,
    verifiedUnits: order.taskUpdates.reduce((sum, row) => sum + row.units, 0),
    totalPaise: order.totalPaise,
    advancePaise: order.invoice?.advancePaise ?? 0,
    balancePaise: order.invoice?.balancePaise ?? 0,
    dueAt: order.dueAt.toISOString().slice(0, 10),
    sampleStatus: order.sampleStatus,
    deliveryApproved: order.buyerApprovedDeliveryAt?.toISOString().slice(0, 10) ?? null,
  }));

  return {
    org: buyer.org,
    orders: rows,
    openCount: rows.filter((row) => row.status !== "CLOSED" && row.status !== "VOTE_REJECTED").length,
    awaitingSample: rows.filter((row) => row.status === "SAMPLE_PENDING").length,
    balanceDuePaise: rows.reduce((sum, row) => sum + row.balancePaise, 0),
  };
}

export function buyerFactsToText(facts: BuyerFacts): string {
  const lines = [
    `BUYER: ${facts.org}.`,
    `TOTALS: ${facts.openCount} open order(s); ${facts.awaitingSample} sample(s) waiting for approval; balance due ${rupee(facts.balanceDuePaise)}.`,
    facts.orders.length === 0 ? "ORDERS: none yet." : "ORDERS (this buyer's own orders only):",
  ];
  for (const row of facts.orders) {
    lines.push(
      `- ${row.code} "${row.title}": ${row.status}, ${row.units} ${row.unitLabel}, ${row.verifiedUnits} verified, total ${rupee(row.totalPaise)}, advance ${rupee(row.advancePaise)}, balance ${rupee(row.balancePaise)}, due ${row.dueAt}, sample ${row.sampleStatus}, delivery approved ${row.deliveryApproved ?? "not yet"}.`,
    );
  }
  lines.push(
    "Do not reveal SHG member names, pay slips, material or labour costs, margins, group payouts, the group ledger, other buyers, or anything not listed here.",
  );
  return lines.join("\n");
}
