import { audit } from "../audit";
import { db } from "../db";
import type { AuthUser } from "../session";

const WINDOW_HOURS = 48;

export async function openDispute(orderId: string, reason: string, actor: AuthUser) {
  if (!reason.trim()) throw new Error("TITLE_REQUIRED");
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order) throw new Error("NOT_FOUND");
  const dispute = await db.dispute.create({
    data: {
      orderId,
      raisedByRole: actor.role,
      raisedByUserId: actor.id,
      reason: reason.trim(),
      status: "LEADER_BUYER_WINDOW",
      deadlineAt: new Date(Date.now() + WINDOW_HOURS * 60 * 60 * 1000),
    },
  });
  await audit(actor, "DISPUTE_OPENED", "dispute", dispute.id, { orderId });
  return dispute;
}

/** Leader and buyer settle it themselves inside 48 hours. */
export async function settleDispute(disputeId: string, resolution: string, actor: AuthUser) {
  const dispute = await db.dispute.findUnique({ where: { id: disputeId } });
  if (!dispute) throw new Error("NOT_FOUND");
  if (dispute.status === "RESOLVED") throw new Error("ALREADY");
  if (!resolution.trim()) throw new Error("TITLE_REQUIRED");
  await db.dispute.update({
    where: { id: disputeId },
    data: { status: "RESOLVED", resolution: resolution.trim(), resolvedAt: new Date() },
  });
  await audit(actor, "DISPUTE_SETTLED", "dispute", disputeId);
}

/** After the window, an Ops ruling needs a second Ops user. */
export async function requestOpsRuling(disputeId: string, resolution: string, actor: AuthUser) {
  const dispute = await db.dispute.findUnique({ where: { id: disputeId } });
  if (!dispute) throw new Error("NOT_FOUND");
  if (dispute.status === "RESOLVED") throw new Error("ALREADY");
  if (actor.role !== "OPS") throw new Error("BLOCKED:Ops only");
  if (!resolution.trim()) throw new Error("TITLE_REQUIRED");

  await db.approval.upsert({
    where: { kind_targetId_requestedById: { kind: "DISPUTE_RULING", targetId: disputeId, requestedById: actor.id } },
    update: { status: "REQUESTED", payload: JSON.stringify({ resolution }), approvedById: null, decidedAt: null },
    create: {
      kind: "DISPUTE_RULING",
      targetId: disputeId,
      requestedById: actor.id,
      payload: JSON.stringify({ resolution }),
    },
  });
  await db.dispute.update({
    where: { id: disputeId },
    data: { status: "OPS_RULING", opsUserId: actor.id },
  });
  await audit(actor, "DISPUTE_RULING_REQUESTED", "dispute", disputeId);
}
