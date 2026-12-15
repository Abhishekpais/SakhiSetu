import { audit } from "../audit";
import { db } from "../db";
import { notifyLeaderSmsAndIvr } from "./leader-notify";
import { sendMemberMessages } from "./messages";
import { computePayableUnits } from "../handoff";
import { assertPaise } from "../money";
import { getPolicy } from "../policy";
import type { AuthUser } from "../session";
import type { BallotChoice, Category } from "../types";
import { computeQuote } from "../quote";
import { tallyVote } from "../vote";
import { enforceExpiredVotesForOrder } from "./order-workflow";

export type NewOrderInput = {
  title: string;
  category: Category;
  units: number;
  unitLabel: string;
  dueAt: Date;
  materialPaise: number;
  labourPaise: number;
  transportPaise?: number;
  marginPct: number;
};

function orderCode(): string {
  return `ORD-${Date.now().toString(36).toUpperCase()}`;
}

export async function createOrder(buyerId: string, shgId: string, input: NewOrderInput, actor: AuthUser) {
  if (!input.title.trim()) throw new Error("TITLE_REQUIRED");
  if (!Number.isInteger(input.units) || input.units <= 0) throw new Error("UNITS_INVALID");
  assertPaise(input.materialPaise, "material");
  assertPaise(input.labourPaise, "labour");

  const policy = await getPolicy();
  const cleanTitle = input.title.trim();

  // Prevent accidental double-click / duplicate order submission within 15 seconds
  const recentDuplicate = await db.order.findFirst({
    where: {
      buyerId,
      shgId,
      title: cleanTitle,
      units: input.units,
      createdAt: { gte: new Date(Date.now() - 15_000) },
    },
    include: { quote: true },
  });
  if (recentDuplicate) {
    return recentDuplicate;
  }

  const quote = computeQuote({
    materialPaise: input.materialPaise,
    labourPaise: input.labourPaise,
    transportPaise: input.transportPaise ?? 0,
    marginPct: input.marginPct,
    feePct: policy.feePct,
  });
  const requiresTwoThirds = quote.totalPaise > policy.valueLimitPaise;

  const order = await db.$transaction(async (tx) => {
    const created = await tx.order.create({
      data: {
        code: orderCode(),
        shgId,
        buyerId,
        title: input.title.trim(),
        category: input.category,
        units: input.units,
        unitLabel: input.unitLabel || "pieces",
        dueAt: input.dueAt,
        status: "SAMPLE_PENDING",
        marginPct: input.marginPct,
        feePct: policy.feePct,
        pricePaise: quote.pricePaise,
        feePaise: quote.feePaise,
        totalPaise: quote.totalPaise,
        transportPaise: quote.transportPaise,
        sampleStatus: "NOT_SENT",
        requiresTwoThirds,
      },
    });
    await tx.quote.create({
      data: {
        orderId: created.id,
        materialPaise: quote.materialPaise,
        labourPaise: quote.labourPaise,
        transportPaise: quote.transportPaise,
        marginPct: quote.marginPct,
        marginPaise: quote.marginPaise,
        pricePaise: quote.pricePaise,
        feePct: quote.feePct,
        feePaise: quote.feePaise,
        totalPaise: quote.totalPaise,
        formula: quote.formula,
      },
    });
    await tx.invoice.create({
      data: {
        orderId: created.id,
        subtotalPaise: quote.pricePaise,
        materialPaise: quote.materialPaise,
        labourPaise: quote.labourPaise,
        transportPaise: quote.transportPaise,
        marginPaise: quote.marginPaise,
        productPaise: quote.labourPaise + quote.marginPaise,
        feePaise: quote.feePaise,
        totalPaise: quote.totalPaise,
        advancePaise: 0,
        balancePaise: quote.totalPaise,
        status: "DRAFT",
      },
    });
    return created;
  });

  await audit(actor, "ORDER_CREATED", "order", order.id, { totalPaise: quote.totalPaise, requiresTwoThirds });
  void notifyLeaderSmsAndIvr({
    shgId,
    recordType: "order",
    recordId: order.id,
    commentText: `New order ${order.code}: ${order.title} (${order.units} ${order.unitLabel}).`,
  });
  return order;
}

/** The SHG sends a sample batch; the buyer reviews it before ordering in full. */
export async function sendSampleBatch(orderId: string, actor: AuthUser) {
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order) throw new Error("NOT_FOUND");
  if (order.status !== "SAMPLE_PENDING") throw new Error("BLOCKED:sample already approved");
  await db.order.update({
    where: { id: orderId },
    data: { sampleStatus: "SENT", sampleSentAt: new Date(), sampleRejectReason: null },
  });
  await audit(actor, "SAMPLE_SENT", "order", orderId);
}

/** Buyer rejects the sample with a reason; the SHG can send a revised batch. */
export async function rejectSample(orderId: string, reason: string, actor: AuthUser) {
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order) throw new Error("NOT_FOUND");
  if (order.status !== "SAMPLE_PENDING") throw new Error("ALREADY");
  if (order.sampleStatus !== "SENT") throw new Error("BLOCKED:sample not sent");
  await db.order.update({
    where: { id: orderId },
    data: {
      sampleStatus: "REJECTED",
      sampleRejectReason: reason.trim().slice(0, 500) || null,
      sampleFeedback: reason.trim().slice(0, 500) || null,
    },
  });
  await audit(actor, "SAMPLE_REJECTED", "order", orderId);
  const text = reason.trim().slice(0, 500) || `Sample rejected for order ${order.code}.`;
  void notifyLeaderSmsAndIvr({
    shgId: order.shgId,
    recordType: "order",
    recordId: orderId,
    commentText: text,
  });
}

/** Buyer feedback that is neither an approval nor a rejection (yet). */
export async function saveSampleFeedback(orderId: string, feedback: string, actor: AuthUser) {
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order) throw new Error("NOT_FOUND");
  if (order.status !== "SAMPLE_PENDING") throw new Error("ALREADY");
  const text = feedback.trim().slice(0, 500);
  await db.order.update({ where: { id: orderId }, data: { sampleFeedback: text } });
  await audit(actor, "SAMPLE_FEEDBACK", "order", orderId);
  if (text) {
    void notifyLeaderSmsAndIvr({
      shgId: order.shgId,
      recordType: "order",
      recordId: orderId,
      commentText: text,
    });
  }
}

/** Buyer approves the sample and picks the advance (30-50%). */
export async function approveSample(orderId: string, advancePct: number, actor: AuthUser) {
  if (!Number.isInteger(advancePct) || advancePct < 30 || advancePct > 50) throw new Error("ADVANCE_INVALID");
  const order = await db.order.findUnique({ where: { id: orderId }, include: { invoice: true } });
  if (!order || !order.invoice) throw new Error("NOT_FOUND");
  if (order.status !== "SAMPLE_PENDING") throw new Error("ALREADY");
  if (order.sampleStatus !== "SENT") throw new Error("BLOCKED:sample not sent");

  const advancePaise = Math.round((order.invoice.totalPaise * advancePct) / 100);
  await db.$transaction([
    db.order.update({
      where: { id: orderId },
      data: {
        status: "SAMPLE_APPROVED",
        sampleStatus: "APPROVED",
        advancePct,
        sampleApprovedAt: new Date(),
      },
    }),
    db.invoice.update({
      where: { orderId },
      data: {
        advancePaise,
        balancePaise: order.invoice.totalPaise - advancePaise,
        status: "DRAFT",
      },
    }),
  ]);
  await audit(actor, "SAMPLE_APPROVED", "order", orderId, { advancePct, advancePaise });
}

/** Buyer rates the group once the delivery is approved. One rating per order. */
export async function rateGroup(orderId: string, rating: number, actor: AuthUser) {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new Error("RATING_INVALID");
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order) throw new Error("NOT_FOUND");
  if (!order.buyerApprovedDeliveryAt) throw new Error("BLOCKED:delivery not approved");
  if (order.buyerRating) throw new Error("ALREADY");
  await db.$transaction([
    db.order.update({ where: { id: orderId }, data: { buyerRating: rating } }),
    db.shg.update({
      where: { id: order.shgId },
      data: { ratingSum: { increment: rating }, ratingCount: { increment: 1 } },
    }),
  ]);
  await audit(actor, "GROUP_RATED", "order", orderId, { rating });
}

export async function openVote(orderId: string, actor: AuthUser) {
  const order = await db.order.findUnique({
    where: { id: orderId },
    include: {
      shg: { include: { members: { where: { active: true }, select: { id: true, phone: true } } } },
      vote: true,
      quote: true,
    },
  });
  if (!order) throw new Error("NOT_FOUND");
  if (order.sampleStatus === "REJECTED") throw new Error("BLOCKED:sample was rejected");
  if (order.status !== "SAMPLE_APPROVED" && order.status !== "SAMPLE_PENDING" && order.status !== "DRAFT") {
    throw new Error("BLOCKED:order not ready for a vote");
  }
  if (order.vote) throw new Error("ALREADY");

  const policy = await getPolicy();
  const closesAt = new Date(Date.now() + policy.voteWindowHours * 60 * 60 * 1000);
  await db.vote.create({
    data: {
      orderId,
      quorumPct: policy.quorumPct,
      requiresTwoThirds: order.requiresTwoThirds,
      closesAt,
      status: "OPEN",
    },
  });
  await db.order.update({ where: { id: orderId }, data: { status: "VOTING" } });
  await audit(actor, "VOTE_OPENED", "order", orderId, { quorumPct: policy.quorumPct, closesAt });

  // Notify active SHG members via SMS with their individual estimated earnings
  const memberCount = Math.max(1, order.shg.activeMembers || order.shg.members.length);
  const labourPaise = order.quote?.labourPaise ?? 0;
  const perMemberPaise = Math.floor(labourPaise / memberCount);
  const perMemberRupees = (perMemberPaise / 100).toFixed(0);
  const memberIds = order.shg.members.filter((m) => Boolean(m.phone)).map((m) => m.id);
  if (memberIds.length > 0) {
    try {
      await sendMemberMessages({
        actor,
        memberIds,
        body:
          `SakhiSetu Vote (${order.code}): ${order.title} (${order.units} ${order.unitLabel}). ` +
          `Your estimated share: Rs.${perMemberRupees}. Please vote Yes or No.`,
      });
    } catch {
      // Non-fatal if SMS gateway is unconfigured
    }
  }

  return { closesAt };
}

export async function rejectOrder(orderId: string, reason: string, actor: AuthUser) {
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order) throw new Error("NOT_FOUND");
  if (order.shgId && actor.shgId && order.shgId !== actor.shgId) throw new Error("FORBIDDEN");
  if (!["DRAFT", "SAMPLE_PENDING", "SAMPLE_APPROVED"].includes(order.status)) {
    throw new Error("BLOCKED:order cannot be rejected at this stage");
  }
  const cleanReason = reason.trim().slice(0, 500) || "Rejected by SHG leader";
  await db.order.update({
    where: { id: orderId },
    data: { status: "VOTE_REJECTED", sampleRejectReason: cleanReason },
  });
  await audit(actor, "ORDER_REJECTED", "order", orderId, { reason: cleanReason });
}

export async function castBallot(memberId: string, orderId: string, choice: BallotChoice, actor: AuthUser) {
  const vote = await db.vote.findUnique({ where: { orderId }, include: { order: true } });
  if (!vote || vote.status !== "OPEN") throw new Error("NOT_FOUND");
  if (vote.order.status !== "VOTING") throw new Error("NOT_FOUND");
  if (vote.closesAt.getTime() < Date.now()) {
    await enforceExpiredVotesForOrder(orderId);
    throw new Error("VOTE_EXPIRED");
  }
  const existing = await db.ballot.findUnique({ where: { voteId_memberId: { voteId: vote.id, memberId } } });
  if (existing) throw new Error("ALREADY");
  await db.ballot.create({ data: { voteId: vote.id, memberId, choice } });
  await audit(actor, "BALLOT_CAST", "vote", vote.id, { choice });
}

export async function closeVote(orderId: string, actor: AuthUser) {
  const order = await db.order.findUnique({
    where: { id: orderId },
    include: { vote: { include: { ballots: true } }, shg: { include: { members: { where: { active: true } } } } },
  });
  if (!order || !order.vote) throw new Error("NOT_FOUND");
  if (order.vote.status !== "OPEN") throw new Error("ALREADY");

  const counts = { YES: 0, NO: 0, ABSTAIN: 0 };
  for (const ballot of order.vote.ballots) {
    const choice = ballot.choice as BallotChoice;
    if (choice in counts) counts[choice] += 1;
  }
  const tally = tallyVote({
    activeMembers: order.shg.activeMembers || order.shg.members.length,
    quorumPct: order.vote.quorumPct,
    requiresTwoThirds: order.vote.requiresTwoThirds,
    counts,
  });

  await db.$transaction([
    db.vote.update({
      where: { id: order.vote.id },
      data: { status: tally.passed ? "PASSED" : "REJECTED", closedAt: new Date(), reason: tally.reason },
    }),
    db.order.update({
      where: { id: orderId },
      data: { status: tally.passed ? "VOTE_PASSED" : "VOTE_REJECTED" },
    }),
  ]);
  await audit(actor, "VOTE_CLOSED", "order", orderId, {
    yes: tally.yes,
    no: tally.no,
    abstain: tally.abstain,
    reason: tally.reason,
  });
  return tally;
}

/**
 * Splits units across members, each allocation carrying its one-line "why".
 * A zero takes the member off the order; units she has already confirmed stay
 * hers, so an allocation can never be cut below them.
 */
export async function allocateWork(
  orderId: string,
  rows: { memberId: string; units: number; why: string }[],
  actor: AuthUser,
) {
  const order = await db.order.findUnique({
    where: { id: orderId },
    include: {
      decisionVotes: true,
      sampleTasks: { select: { id: true } },
      sampleVersions: { select: { id: true } },
    },
  });
  if (!order) throw new Error("NOT_FOUND");
  if (order.status !== "VOTE_PASSED" && order.status !== "IN_PRODUCTION") throw new Error("BLOCKED:vote not passed");
  const finalVote = order.decisionVotes.find((v) => v.kind === "FINAL_APPROVAL");
  if (finalVote && finalVote.status !== "PASSED") {
    throw new Error("BLOCKED:final SHG approval required");
  }
  if ((order.sampleTasks.length > 0 || order.sampleVersions.length > 0) && !finalVote) {
    throw new Error("BLOCKED:final SHG approval required before bulk production");
  }

  for (const row of rows) {
    if (!Number.isInteger(row.units) || row.units < 0) throw new Error("UNITS_INVALID");
  }

  const total = rows.reduce((sum, row) => sum + row.units, 0);
  if (total > order.units) throw new Error("BLOCKED:more units than the order");
  const allocated = await db.allocation.aggregate({
    where: {
      orderId,
      memberId: { notIn: rows.map((row) => row.memberId) },
      units: { gt: 0 },
    },
    _sum: { units: true },
  });
  if (total + (allocated._sum.units ?? 0) > order.units) throw new Error("BLOCKED:more units than the order");

  // Work already confirmed cannot be taken away by a later re-split.
  const confirmed = await db.taskUpdate.findMany({
    where: { orderId, status: "VERIFIED" },
    select: { memberId: true, units: true },
  });
  const confirmedByMember = new Map<string, number>();
  for (const row of confirmed) {
    confirmedByMember.set(row.memberId, (confirmedByMember.get(row.memberId) ?? 0) + row.units);
  }
  for (const row of rows) {
    if (row.units < (confirmedByMember.get(row.memberId) ?? 0)) {
      throw new Error("BLOCKED:units already confirmed");
    }
  }

  await db.$transaction(async (tx) => {
    for (const row of rows) {
      if (row.units === 0) {
        await tx.allocation.deleteMany({ where: { orderId, memberId: row.memberId } });
        continue;
      }
      await tx.allocation.upsert({
        where: { orderId_memberId: { orderId, memberId: row.memberId } },
        update: { units: row.units, why: row.why },
        create: { orderId, memberId: row.memberId, units: row.units, why: row.why },
      });
    }
    await tx.order.update({ where: { id: orderId }, data: { status: "IN_PRODUCTION" } });
  });
  await audit(actor, "WORK_ALLOCATED", "order", orderId, { lines: rows.length, units: total });
}

export async function recordTaskUpdate(
  input: {
    memberId: string;
    orderId: string;
    units: number;
    clientId: string;
    note?: string;
    attachmentUrl?: string;
  },
  actor: AuthUser,
) {
  if (!Number.isInteger(input.units) || input.units <= 0) throw new Error("UNITS_INVALID");
  const existing = await db.taskUpdate.findUnique({ where: { clientId: input.clientId } });
  if (existing) return existing; // offline replay is idempotent

  // A member can confirm only the units actually assigned to her (including
  // units from earlier confirmations on the same order), never more.
  const allocation = await db.allocation.findUnique({
    where: { orderId_memberId: { orderId: input.orderId, memberId: input.memberId } },
  });
  if (!allocation || allocation.units <= 0) throw new Error("BLOCKED:no allocation");
  const confirmed = await db.taskUpdate.aggregate({
    where: { orderId: input.orderId, memberId: input.memberId, status: "VERIFIED" },
    _sum: { units: true },
  });
  const remaining = allocation.units - (confirmed._sum.units ?? 0);
  if (input.units > remaining) throw new Error("BLOCKED:more units than allocated");

  const order = await db.order.findUnique({
    where: { id: input.orderId },
    include: { quote: true },
  });
  const lockedRatePaise = order
    ? Math.floor((order.quote?.labourPaise ?? 0) / Math.max(1, order.units))
    : 0;

  const created = await db.taskUpdate.create({
    data: {
      clientId: input.clientId,
      orderId: input.orderId,
      memberId: input.memberId,
      units: input.units,
      ratePaise: lockedRatePaise,
      note: input.note?.trim() || null,
      attachmentUrl: input.attachmentUrl?.trim() || null,
      status: "VERIFIED",
    },
  });
  await audit(actor, "UNITS_UPDATED", "order", input.orderId, {
    units: input.units,
    ratePaise: lockedRatePaise,
    clientId: input.clientId,
  });
  if (order) {
    void notifyLeaderSmsAndIvr({
      shgId: order.shgId,
      recordType: "task_update",
      recordId: created.id,
      commentText: `Task update on ${order.code}: ${input.units} units recorded.`,
    });
  }
  return created;
}

export async function reviewTaskUpdate(input: {
  taskUpdateId: string;
  decision: "VERIFIED" | "REJECTED";
  reason?: string;
  actor: AuthUser;
}) {
  if (input.actor.role !== "LEADER" && input.actor.role !== "OPS") {
    throw new Error("FORBIDDEN");
  }
  const entry = await db.taskUpdate.findUnique({
    where: { id: input.taskUpdateId },
    include: { order: { select: { shgId: true } } },
  });
  if (!entry) throw new Error("NOT_FOUND");
  if (input.actor.role === "LEADER" && entry.order.shgId !== input.actor.shgId) {
    throw new Error("NOT_FOUND");
  }

  const reason = (input.reason ?? "").trim();
  if (input.decision === "REJECTED" && !reason) {
    throw new Error("REJECTION_REASON_REQUIRED");
  }

  const updated = await db.taskUpdate.update({
    where: { id: entry.id },
    data: {
      status: input.decision,
      reviewedBy: input.actor.id,
      reviewedAt: new Date(),
      rejectionReason: input.decision === "REJECTED" ? reason : null,
      disputeStatus: entry.disputeStatus === "OPEN" ? "RESOLVED" : entry.disputeStatus,
    },
  });

  await audit(input.actor, "TASK_REVIEWED", "task_update", entry.id, {
    decision: input.decision,
    reason: reason || null,
  });
  return updated;
}

export async function flagTaskDispute(input: {
  taskUpdateId: string;
  reason: string;
  actor: AuthUser;
}) {
  if (input.actor.role !== "MEMBER" || !input.actor.memberId) {
    throw new Error("FORBIDDEN");
  }
  const reason = input.reason.trim();
  if (!reason) throw new Error("DISPUTE_REASON_REQUIRED");

  const entry = await db.taskUpdate.findUnique({ where: { id: input.taskUpdateId } });
  if (!entry || entry.memberId !== input.actor.memberId) {
    throw new Error("NOT_FOUND");
  }

  const updated = await db.taskUpdate.update({
    where: { id: entry.id },
    data: {
      disputeStatus: "OPEN",
      disputeReason: reason,
      disputedAt: new Date(),
    },
  });

  await audit(input.actor, "TASK_DISPUTE_RAISED", "task_update", entry.id, { reason });
  return updated;
}

export async function requestHandoff(
  input: { orderId: string; fromMemberId: string; toMemberId: string; units: number; reason?: string },
  actor: AuthUser,
) {
  if (input.fromMemberId === input.toMemberId) throw new Error("BLOCKED:same member");
  if (!Number.isInteger(input.units) || input.units <= 0) throw new Error("UNITS_INVALID");
  const handoff = await db.handoff.create({
    data: {
      orderId: input.orderId,
      fromMemberId: input.fromMemberId,
      toMemberId: input.toMemberId,
      units: input.units,
      reason: input.reason ?? null,
      status: "REQUESTED",
    },
  });
  await audit(actor, "HANDOFF_REQUESTED", "handoff", handoff.id, { units: input.units });
  return handoff;
}

export async function respondHandoff(handoffId: string, accept: boolean, actor: AuthUser) {
  const handoff = await db.handoff.findUnique({ where: { id: handoffId } });
  if (!handoff) throw new Error("NOT_FOUND");
  if (handoff.status !== "REQUESTED") throw new Error("ALREADY");
  await db.handoff.update({
    where: { id: handoffId },
    data: { status: accept ? "ACCEPTED" : "DECLINED", acceptedAt: new Date() },
  });
  await audit(actor, accept ? "HANDOFF_ACCEPTED" : "HANDOFF_DECLINED", "handoff", handoffId);
}

/** Only the leader's quality gate moves credit, and only once. */
export async function verifyHandoff(handoffId: string, verifiedUnits: number, actor: AuthUser) {
  const handoff = await db.handoff.findUnique({ where: { id: handoffId }, include: { order: true } });
  if (!handoff) throw new Error("NOT_FOUND");
  if (handoff.status !== "ACCEPTED") throw new Error("BLOCKED:helper has not accepted");
  if (!Number.isInteger(verifiedUnits) || verifiedUnits <= 0) throw new Error("UNITS_INVALID");
  const units = Math.min(verifiedUnits, handoff.units);

  await db.$transaction([
    db.handoff.update({
      where: { id: handoffId },
      data: { status: "VERIFIED", units, verifiedAt: new Date(), verifiedByUserId: actor.id },
    }),
    db.qualityCheck.create({
      data: {
        orderId: handoff.orderId,
        handoffId,
        passed: true,
        verifiedUnits: units,
        checklist: JSON.stringify({ handoffUnits: units }),
        checkedByUserId: actor.id,
      },
    }),
  ]);
  await audit(actor, "HANDOFF_VERIFIED", "handoff", handoffId, { units });
}

/**
 * The leader closes production. There is no quality checklist: the buyer is
 * the one who checks the goods, by approving (or refusing) the delivery.
 */
export async function markReadyForDelivery(orderId: string, actor: AuthUser) {
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order) throw new Error("NOT_FOUND");
  if (order.status !== "IN_PRODUCTION") throw new Error("BLOCKED:production not running");
  await db.order.update({ where: { id: orderId }, data: { status: "DELIVERY_PENDING" } });
  await audit(actor, "READY_FOR_DELIVERY", "order", orderId);
}

export async function buyerApproveDelivery(orderId: string, actor: AuthUser) {
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order) throw new Error("NOT_FOUND");
  if (order.status !== "DELIVERY_PENDING" && order.status !== "DELIVERED") throw new Error("BLOCKED:delivery not marked ready");
  if (order.buyerApprovedDeliveryAt) throw new Error("ALREADY");
  await db.order.update({
    where: { id: orderId },
    data: { deliveredAt: new Date(), buyerApprovedDeliveryAt: new Date(), status: "DELIVERED" },
  });
  await audit(actor, "DELIVERY_APPROVED", "order", orderId);
}

/** Verified units per member for one order (hand-offs applied exactly once). */
export async function payableUnitsForOrder(orderId: string) {
  const [updates, handoffs] = await Promise.all([
    db.taskUpdate.findMany({ where: { orderId, status: "VERIFIED" }, select: { memberId: true, units: true } }),
    db.handoff.findMany({
      where: { orderId },
      select: { id: true, fromMemberId: true, toMemberId: true, units: true, status: true },
    }),
  ]);
  return computePayableUnits({ taskUpdates: updates, handoffs });
}
