import { initiateSelfHostedIvrCall } from "@/integrations/selfhosted-ivr";
import { audit } from "../audit";
import { db } from "../db";
import { generateTemporaryPin, hashPin } from "../pin";
import type { AuthUser } from "../session";
import { PIN_LENGTH, type Role } from "../types";

/**
 * Reset without OTP. A leader, Sakhi or Ops user triggers it; the system makes
 * a temporary PIN and reads it to the user by an automated call. The caller
 * never sees it, and it must be changed at first login.
 * An Ops reset needs a second Ops user to approve before the call goes out.
 */
async function performReset(targetUserId: string, triggerId: string) {
  const target = await db.user.findUnique({ where: { id: targetUserId }, include: { member: true, buyer: true, opsStaff: true } });
  if (!target) throw new Error("NOT_FOUND");

  const length = PIN_LENGTH[target.role as Role] ?? 6;
  const temporary = generateTemporaryPin(length);
  const to = target.member?.phone ?? target.phone ?? "";
  if (!to) throw new Error("PHONE_MISSING");

  const call = await initiateSelfHostedIvrCall({
    phone: to,
    promptText: `Your temporary SakhiSetu PIN is ${temporary.split("").join(" ")}. Please change it after signing in.`,
  });
  const callData = (call.data ?? {}) as { id?: string; callId?: string };
  const callRef = callData.id ?? callData.callId ?? `pin-reset-${Date.now()}`;

  await db.$transaction([
    db.user.update({
      where: { id: target.id },
      data: {
        pinHash: await hashPin(temporary),
        mustChangePin: true,
        failedCount: 0,
        lockedUntil: null,
        resetRequired: false,
      },
    }),
    db.pinReset.create({
      data: {
        userId: target.id,
        requestedById: triggerId,
        channel: "VOICE_CALL",
        callRef,
        status: "CALLED",
        completedAt: new Date(),
      },
    }),
  ]);

  await audit(null, "PIN_RESET_CALLED", "user", target.id, { callRef, triggerId });
  return { callRef };
}

export async function requestPinReset(targetUserId: string, actor: AuthUser): Promise<{ needsSecondApproval: boolean; callRef?: string }> {
  const target = await db.user.findUnique({ where: { id: targetUserId } });
  if (!target) throw new Error("NOT_FOUND");
  // Nobody may reset their own login through this path.
  if (target.id === actor.id) throw new Error("BLOCKED:own PIN");

  if (actor.role === "OPS") {
    await db.approval.upsert({
      where: { kind_targetId_requestedById: { kind: "PIN_RESET", targetId: targetUserId, requestedById: actor.id } },
      update: { status: "REQUESTED", approvedById: null, decidedAt: null },
      create: { kind: "PIN_RESET", targetId: targetUserId, requestedById: actor.id },
    });
    await audit(actor, "PIN_RESET_REQUESTED", "user", targetUserId);
    return { needsSecondApproval: true };
  }

  const { callRef } = await performReset(targetUserId, actor.id);
  await audit(actor, "PIN_RESET_TRIGGERED", "user", targetUserId, { callRef });
  return { needsSecondApproval: false, callRef };
}

/** Second Ops user approves; only then is the automated call placed. */
export async function approveRequest(approvalId: string, actor: AuthUser): Promise<void> {
  const approval = await db.approval.findUnique({ where: { id: approvalId } });
  if (!approval) throw new Error("NOT_FOUND");
  if (approval.status === "APPROVED") throw new Error("ALREADY");
  if (approval.requestedById === actor.id) throw new Error("BLOCKED:you cannot approve your own request");
  if (actor.role !== "OPS") throw new Error("BLOCKED:second Ops user required");

  if (approval.kind === "PIN_RESET") {
    await performReset(approval.targetId, approval.requestedById);
  }

  if (approval.kind === "POLICY_CHANGE" && approval.payload) {
    const payload = JSON.parse(approval.payload) as Record<string, number>;
    await db.policy.upsert({
      where: { id: "singleton" },
      update: payload,
      create: { id: "singleton", ...payload },
    });
  }

  if (approval.kind === "DISPUTE_RULING") {
    const payload = approval.payload ? (JSON.parse(approval.payload) as { resolution?: string }) : {};
    await db.dispute.update({
      where: { id: approval.targetId },
      data: {
        status: "RESOLVED",
        resolution: payload.resolution ?? "Ruled by Ops",
        secondOpsUserId: actor.id,
        resolvedAt: new Date(),
      },
    });
  }

  await db.approval.update({
    where: { id: approvalId },
    data: { status: "APPROVED", approvedById: actor.id, decidedAt: new Date() },
  });
  await audit(actor, "APPROVAL_GRANTED", approval.kind, approval.targetId, { approvalId });
}

export async function requestPolicyChange(values: Record<string, number>, actor: AuthUser): Promise<void> {
  await db.approval.upsert({
    where: { kind_targetId_requestedById: { kind: "POLICY_CHANGE", targetId: "policy", requestedById: actor.id } },
    update: { status: "REQUESTED", payload: JSON.stringify(values), decidedAt: null, approvedById: null },
    create: {
      kind: "POLICY_CHANGE",
      targetId: "policy",
      requestedById: actor.id,
      payload: JSON.stringify(values),
    },
  });
  await audit(actor, "POLICY_CHANGE_REQUESTED", "policy", "policy", values);
}
