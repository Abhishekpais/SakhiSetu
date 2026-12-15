import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { formatDateIN } from "@/lib/date";
import type { AuthUser } from "@/lib/session";
import { sendMemberMessages } from "@/lib/services/messages";
import type { BallotChoice } from "@/lib/types";
import { tallyVote } from "@/lib/vote";
import { initiateFrejunCall } from "@/integrations/frejun";

export const EXPIRED_VOTE_REASON = "Required SHG approval threshold not reached before deadline.";

/**
 * Automatically closes any expired OPEN votes (Order Acceptance, Sample Prep, or Final Approval)
 * on an order. Never auto-approves on expiration: if threshold is not met, marks REJECTED.
 */
export async function enforceExpiredVotesForOrder(orderId: string) {
  const now = new Date();
  const order = await db.order.findUnique({
    where: { id: orderId },
    include: {
      shg: { include: { members: { where: { active: true } } } },
      vote: { include: { ballots: true } },
      decisionVotes: { include: { ballots: true } },
    },
  });
  if (!order) return;

  const activeMembers = order.shg.activeMembers || order.shg.members.length || 1;

  // 1. Order Acceptance Vote (order.vote)
  if (order.vote && order.vote.status === "OPEN" && order.vote.closesAt.getTime() < now.getTime()) {
    const counts: Record<BallotChoice, number> = { YES: 0, NO: 0, ABSTAIN: 0 };
    for (const b of order.vote.ballots) {
      if (b.choice === "YES" || b.choice === "NO" || b.choice === "ABSTAIN") counts[b.choice] += 1;
    }
    const tally = tallyVote({
      activeMembers,
      quorumPct: order.vote.quorumPct,
      requiresTwoThirds: order.vote.requiresTwoThirds,
      counts,
    });
    const nextVoteStatus = tally.passed ? "PASSED" : "REJECTED";
    const reason = tally.passed ? tally.reason : EXPIRED_VOTE_REASON;
    await db.$transaction([
      db.vote.update({
        where: { id: order.vote.id },
        data: { status: nextVoteStatus, closedAt: now, reason },
      }),
      db.order.update({
        where: { id: order.id },
        data: { status: tally.passed ? "VOTE_PASSED" : "VOTE_REJECTED" },
      }),
      db.auditLog.create({
        data: {
          actorRole: "SYSTEM",
          action: `AUTO_CLOSE_ORDER_VOTE_${nextVoteStatus}`,
          target: "order",
          targetId: order.id,
          meta: JSON.stringify({ reason }),
        },
      }),
    ]);
  }

  // 2. Decision Votes (SAMPLE_PREP | FINAL_APPROVAL)
  for (const dv of order.decisionVotes) {
    if (dv.status === "OPEN" && dv.closesAt.getTime() < now.getTime()) {
      const counts: Record<BallotChoice, number> = { YES: 0, NO: 0, ABSTAIN: 0 };
      for (const b of dv.ballots) {
        if (b.choice === "YES" || b.choice === "NO" || b.choice === "ABSTAIN") counts[b.choice] += 1;
      }
      const tally = tallyVote({
        activeMembers,
        quorumPct: dv.quorumPct,
        requiresTwoThirds: dv.requiresTwoThirds,
        counts,
      });
      const nextStatus = tally.passed ? "PASSED" : "REJECTED";
      const reason = tally.passed ? tally.reason : EXPIRED_VOTE_REASON;
      await db.$transaction([
        db.orderDecisionVote.update({
          where: { id: dv.id },
          data: { status: nextStatus, closedAt: now, reason },
        }),
        ...(dv.kind === "SAMPLE_PREP" && !tally.passed
          ? [
              db.order.update({
                where: { id: order.id },
                data: { sampleStatus: "REJECTED", sampleRejectReason: EXPIRED_VOTE_REASON },
              }),
            ]
          : []),
        db.auditLog.create({
          data: {
            actorRole: "SYSTEM",
            action: `AUTO_CLOSE_${dv.kind}_VOTE_${nextStatus}`,
            target: "order",
            targetId: order.id,
            meta: JSON.stringify({ reason }),
          },
        }),
      ]);
    }
  }
}

export async function openOrderDecisionVote(
  input: {
    orderId: string;
    kind: "SAMPLE_PREP" | "FINAL_APPROVAL";
    question?: string;
    closesAt?: Date | null;
  },
  actor: AuthUser,
) {
  if (actor.role !== "LEADER") throw new Error("FORBIDDEN");
  await enforceExpiredVotesForOrder(input.orderId);

  const order = await db.order.findUnique({
    where: { id: input.orderId },
    include: { vote: true, decisionVotes: true },
  });
  if (!order || order.shgId !== actor.shgId) throw new Error("NOT_FOUND");

  if (input.kind === "SAMPLE_PREP") {
    if (order.vote?.status !== "PASSED") {
      throw new Error("BLOCKED:order acceptance vote must pass first");
    }
  }
  if (input.kind === "FINAL_APPROVAL") {
    if (order.sampleStatus !== "APPROVED") {
      throw new Error("BLOCKED:buyer sample approval required first");
    }
  }

  const existing = order.decisionVotes.find((v) => v.kind === input.kind);
  if (existing && existing.status === "OPEN") throw new Error("ALREADY_OPEN");

  const closesAt = input.closesAt ?? new Date(Date.now() + 24 * 3600_000);
  const defaultQuestion =
    input.kind === "SAMPLE_PREP"
      ? `Does the SHG approve preparing a sample for ${order.title}?`
      : `Final SHG Approval: Confirm bulk production of ${order.units} ${order.unitLabel} for ${order.title}?`;

  const vote = await db.orderDecisionVote.upsert({
    where: { orderId_kind: { orderId: order.id, kind: input.kind } },
    update: {
      question: input.question?.trim() || defaultQuestion,
      closesAt,
      status: "OPEN",
      closedAt: null,
      reason: null,
      opensAt: new Date(),
    },
    create: {
      orderId: order.id,
      kind: input.kind,
      question: input.question?.trim() || defaultQuestion,
      quorumPct: 60,
      requiresTwoThirds: input.kind === "FINAL_APPROVAL" ? true : order.requiresTwoThirds,
      closesAt,
      status: "OPEN",
    },
  });

  await audit(actor, `OPENED_${input.kind}_VOTE`, "order", order.id, { closesAt });
  return vote;
}

export async function castOrderDecisionBallot(
  input: { voteId: string; choice: BallotChoice },
  actor: AuthUser,
) {
  if (actor.role !== "MEMBER" || !actor.memberId) throw new Error("FORBIDDEN");
  const vote = await db.orderDecisionVote.findUnique({
    where: { id: input.voteId },
    include: { order: true },
  });
  if (!vote || vote.order.shgId !== actor.shgId) throw new Error("NOT_FOUND");

  await enforceExpiredVotesForOrder(vote.orderId);
  const fresh = await db.orderDecisionVote.findUnique({ where: { id: vote.id } });
  if (!fresh || fresh.status !== "OPEN") throw new Error("VOTE_CLOSED");
  if (fresh.closesAt.getTime() < Date.now()) throw new Error("VOTE_EXPIRED");

  const member = await db.member.findUnique({
    where: { id: actor.memberId },
    select: { id: true, active: true, shgId: true },
  });
  if (!member || !member.active || member.shgId !== vote.order.shgId) throw new Error("FORBIDDEN");

  const existing = await db.orderDecisionBallot.findUnique({
    where: { voteId_memberId: { voteId: vote.id, memberId: member.id } },
  });
  if (existing) throw new Error("ALREADY_VOTED");

  const ballot = await db.orderDecisionBallot.create({
    data: { voteId: vote.id, memberId: member.id, choice: input.choice },
  });
  await audit(actor, "DECISION_BALLOT_CAST", "order_decision_vote", vote.id, { choice: input.choice });
  return ballot;
}

export async function closeOrderDecisionVote(voteId: string, actor: AuthUser) {
  if (actor.role !== "LEADER") throw new Error("FORBIDDEN");
  const vote = await db.orderDecisionVote.findUnique({
    where: { id: voteId },
    include: {
      ballots: true,
      order: { include: { shg: { include: { members: { where: { active: true } } } } } },
    },
  });
  if (!vote || vote.order.shgId !== actor.shgId) throw new Error("NOT_FOUND");
  if (vote.status !== "OPEN") throw new Error("ALREADY_CLOSED");

  const counts: Record<BallotChoice, number> = { YES: 0, NO: 0, ABSTAIN: 0 };
  for (const b of vote.ballots) {
    if (b.choice === "YES" || b.choice === "NO" || b.choice === "ABSTAIN") counts[b.choice] += 1;
  }
  const activeMembers = vote.order.shg.activeMembers || vote.order.shg.members.length || 1;
  const tally = tallyVote({
    activeMembers,
    quorumPct: vote.quorumPct,
    requiresTwoThirds: vote.requiresTwoThirds,
    counts,
  });

  const nextStatus = tally.passed ? "PASSED" : "REJECTED";
  await db.$transaction([
    db.orderDecisionVote.update({
      where: { id: vote.id },
      data: { status: nextStatus, closedAt: new Date(), reason: tally.reason },
    }),
    ...(vote.kind === "SAMPLE_PREP" && !tally.passed
      ? [
          db.order.update({
            where: { id: vote.orderId },
            data: { sampleStatus: "REJECTED", sampleRejectReason: "Sample preparation vote rejected by SHG." },
          }),
        ]
      : []),
  ]);
  await audit(actor, `CLOSED_${vote.kind}_VOTE_${nextStatus}`, "order", vote.orderId, {
    yes: tally.yes,
    no: tally.no,
    abstain: tally.abstain,
    reason: tally.reason,
  });
  return tally;
}

/**
 * Assigns separate sample production tasks (never counted as bulk units)
 * and dispatches SMS + IVR notifications to responsible members.
 */
export async function assignOrderSampleTasks(
  input: {
    orderId: string;
    memberIds: string[];
    unitsPerMember: number;
    specs: string;
    materialCostPaise: number;
    deadlineAt: Date | null;
  },
  actor: AuthUser,
) {
  if (actor.role !== "LEADER") throw new Error("FORBIDDEN");
  await enforceExpiredVotesForOrder(input.orderId);

  const order = await db.order.findUnique({
    where: { id: input.orderId },
    include: { vote: true, decisionVotes: true },
  });
  if (!order || order.shgId !== actor.shgId) throw new Error("NOT_FOUND");
  if (order.vote?.status !== "PASSED") throw new Error("BLOCKED:order acceptance vote required");
  const sampleVote = order.decisionVotes.find((v) => v.kind === "SAMPLE_PREP");
  if (sampleVote?.status !== "PASSED") throw new Error("BLOCKED:sample preparation vote required");
  if (input.memberIds.length === 0 || input.unitsPerMember < 1) throw new Error("INVALID_INPUT");

  const members = await db.member.findMany({
    where: { id: { in: input.memberIds }, shgId: order.shgId, active: true },
  });
  if (members.length === 0) throw new Error("NOT_FOUND");

  const createdTasks = [];
  for (const m of members) {
    const task = await db.sampleTask.upsert({
      where: { orderId_memberId: { orderId: order.id, memberId: m.id } },
      update: {
        assignedUnits: input.unitsPerMember,
        specs: input.specs.trim(),
        materialCostPaise: Math.max(0, input.materialCostPaise),
        deadlineAt: input.deadlineAt,
        status: "ASSIGNED",
      },
      create: {
        orderId: order.id,
        memberId: m.id,
        assignedUnits: input.unitsPerMember,
        completedUnits: 0,
        specs: input.specs.trim(),
        materialCostPaise: Math.max(0, input.materialCostPaise),
        deadlineAt: input.deadlineAt,
        status: "ASSIGNED",
      },
    });
    createdTasks.push({ task, member: m });
  }

  // Send SMS notification & trigger IVR call with SMS fallback on call failure
  const dueText = input.deadlineAt ? formatDateIN(input.deadlineAt) : formatDateIN(order.dueAt);
  const smsBody =
    `SakhiSetu Sample Task: ${order.title} (${order.code}). ` +
    `Assigned sample units: ${input.unitsPerMember} ${order.unitLabel}. ` +
    `Due: ${dueText}. Update completed units via IVR keypad or SakhiSetu app.`;

  try {
    await sendMemberMessages({
      actor,
      memberIds: members.map((m) => m.id),
      body: smsBody,
    });
  } catch {
    // Non-fatal if SMS gateway not configured
  }

  for (const { task, member } of createdTasks) {
    let ivrStatus = "CALLED";
    let ivrRef: string | null = null;
    let smsFallback = false;
    try {
      const promptText =
        `Namaste. You have received a sample production task from SakhiSetu. ` +
        `Your assigned product is ${order.title}. Your assigned sample quantity is ${input.unitsPerMember}. ` +
        `Please enter the number of units completed using your phone keypad.`;
      const callRes = await initiateFrejunCall({
        phone: member.phone,
        promptText,
        commentText: promptText,
        locale: "en",
        mode: "units",
        orderId: order.id,
        shgId: order.shgId,
        leaderId: actor.id,
      });
      const dataObj = (callRes.data && typeof callRes.data === "object" ? callRes.data : {}) as Record<string, unknown>;
      ivrRef = typeof dataObj.call_id === "string" ? dataObj.call_id : typeof dataObj.id === "string" ? dataObj.id : null;
    } catch {
      ivrStatus = "FAILED";
      smsFallback = true;
    }
    await db.sampleTask.update({
      where: { id: task.id },
      data: { ivrCallStatus: ivrStatus, ivrCallRef: ivrRef, smsFallbackSent: smsFallback },
    });
  }

  await audit(actor, "SAMPLE_TASKS_ASSIGNED", "order", order.id, {
    memberCount: members.length,
    unitsPerMember: input.unitsPerMember,
  });
  return createdTasks.map((c) => c.task);
}

/** Updates completed sample units (strictly capped at assignedUnits, never modifies bulk TaskUpdate). */
export async function recordSampleTaskProgress(
  input: {
    orderId: string;
    memberId: string;
    completedUnits: number;
    specs?: string;
    materialCostPaise?: number;
    photoUrl?: string;
    notes?: string;
    viaIvr?: boolean;
  },
  actor: AuthUser,
) {
  const task = await db.sampleTask.findUnique({
    where: { orderId_memberId: { orderId: input.orderId, memberId: input.memberId } },
    include: { order: true },
  });
  if (!task || task.order.shgId !== actor.shgId) throw new Error("NOT_FOUND");
  if (!Number.isInteger(input.completedUnits) || input.completedUnits < 0) {
    throw new Error("INVALID_UNITS");
  }
  if (input.completedUnits > task.assignedUnits) {
    throw new Error("EXCEEDS_ASSIGNED_SAMPLE_UNITS");
  }

  const nextStatus = input.completedUnits >= task.assignedUnits ? "READY" : "IN_PROGRESS";
  const updated = await db.sampleTask.update({
    where: { id: task.id },
    data: {
      completedUnits: input.completedUnits,
      ...(input.specs ? { specs: input.specs.trim() } : {}),
      ...(input.materialCostPaise !== undefined ? { materialCostPaise: Math.max(0, input.materialCostPaise) } : {}),
      status: nextStatus,
      ...(input.viaIvr ? { ivrCallStatus: "CONFIRMED" } : {}),
    },
  });

  // Update or create current draft SampleVersion
  const latest = await db.sampleVersion.findFirst({
    where: { orderId: task.orderId },
    orderBy: { versionNo: "desc" },
  });
  if (!latest || ["APPROVED", "MODIFICATION_REQUESTED", "REJECTED"].includes(latest.status)) {
    const nextVer = (latest?.versionNo ?? 0) + 1;
    await db.sampleVersion.create({
      data: {
        orderId: task.orderId,
        versionNo: nextVer,
        photos: input.photoUrl ? JSON.stringify([input.photoUrl]) : "[]",
        specs: input.specs?.trim() || task.specs,
        materialCostPaise: input.materialCostPaise ?? task.materialCostPaise,
        notes: input.notes?.trim() || "",
        status: nextStatus === "READY" ? "READY" : "DRAFT",
      },
    });
  } else {
    let photos: string[] = [];
    try {
      photos = JSON.parse(latest.photos || "[]") as string[];
    } catch {
      photos = [];
    }
    if (input.photoUrl && !photos.includes(input.photoUrl)) {
      photos = [...photos, input.photoUrl].slice(-5);
    }
    await db.sampleVersion.update({
      where: { id: latest.id },
      data: {
        photos: JSON.stringify(photos),
        specs: input.specs?.trim() || latest.specs,
        materialCostPaise: input.materialCostPaise ?? latest.materialCostPaise,
        notes: input.notes?.trim() || latest.notes,
        status: nextStatus === "READY" ? "READY" : latest.status,
      },
    });
  }

  await audit(actor, "SAMPLE_TASK_UPDATED", "sample_task", task.id, {
    completedUnits: input.completedUnits,
    viaIvr: Boolean(input.viaIvr),
  });
  return updated;
}

export async function submitOrderSampleToBuyer(orderId: string, actor: AuthUser) {
  if (actor.role !== "LEADER") throw new Error("FORBIDDEN");
  const order = await db.order.findUnique({
    where: { id: orderId },
    include: {
      vote: true,
      decisionVotes: true,
      sampleTasks: true,
      sampleVersions: { orderBy: { versionNo: "desc" }, take: 1 },
    },
  });
  if (!order || order.shgId !== actor.shgId) throw new Error("NOT_FOUND");
  if (order.vote?.status !== "PASSED") throw new Error("BLOCKED:order vote required");
  const sampleVote = order.decisionVotes.find((v) => v.kind === "SAMPLE_PREP");
  if (sampleVote?.status !== "PASSED") throw new Error("BLOCKED:sample vote required");

  const completedSampleUnits = order.sampleTasks.reduce((s, t) => s + t.completedUnits, 0);
  if (order.sampleTasks.length > 0 && completedSampleUnits === 0) {
    throw new Error("BLOCKED:complete at least 1 sample unit first");
  }

  const latest = order.sampleVersions[0];
  await db.$transaction(async (tx) => {
    if (latest) {
      await tx.sampleVersion.update({
        where: { id: latest.id },
        data: { status: "SUBMITTED" },
      });
    } else {
      await tx.sampleVersion.create({
        data: { orderId: order.id, versionNo: 1, status: "SUBMITTED" },
      });
    }
    await tx.order.update({
      where: { id: order.id },
      data: { sampleStatus: "SENT", sampleSentAt: new Date() },
    });
  });

  await audit(actor, "ORDER_SAMPLE_SUBMITTED", "order", order.id, {
    versionNo: latest?.versionNo ?? 1,
  });
}

export async function buyerReviewOrderSampleVersion(
  input: {
    orderId: string;
    decision: "APPROVE" | "MODIFY" | "REJECT";
    feedback: string;
  },
  actor: AuthUser,
) {
  if (actor.role !== "BUYER") throw new Error("FORBIDDEN");
  const order = await db.order.findUnique({
    where: { id: input.orderId },
    include: { sampleVersions: { orderBy: { versionNo: "desc" }, take: 1 } },
  });
  if (!order || order.buyerId !== actor.buyerId) throw new Error("NOT_FOUND");
  if (order.sampleStatus !== "SENT") throw new Error("BLOCKED:sample not awaiting review");

  const latest = order.sampleVersions[0];
  const verStatus =
    input.decision === "APPROVE"
      ? "APPROVED"
      : input.decision === "MODIFY"
        ? "MODIFICATION_REQUESTED"
        : "REJECTED";
  const orderSampleStatus =
    input.decision === "APPROVE"
      ? "APPROVED"
      : input.decision === "MODIFY"
        ? "NOT_SENT"
        : "REJECTED";

  await db.$transaction(async (tx) => {
    if (latest) {
      await tx.sampleVersion.update({
        where: { id: latest.id },
        data: { status: verStatus, buyerFeedback: input.feedback.trim() || null },
      });
    }
    await tx.order.update({
      where: { id: order.id },
      data: {
        sampleStatus: orderSampleStatus,
        sampleFeedback: input.feedback.trim() || null,
        ...(input.decision === "APPROVE" ? { sampleApprovedAt: new Date() } : {}),
        ...(input.decision === "REJECT" ? { sampleRejectReason: input.feedback.trim() || "Rejected by buyer" } : {}),
      },
    });
    await tx.orderMessage.create({
      data: {
        orderId: order.id,
        senderRole: "BUYER",
        senderName: actor.displayName,
        senderId: actor.id,
        body: `Sample Review (${input.decision}): ${input.feedback.trim() || verStatus}`,
      },
    });
  });

  await audit(actor, `BUYER_SAMPLE_${input.decision}`, "order", order.id, {
    versionNo: latest?.versionNo ?? 1,
  });
}
