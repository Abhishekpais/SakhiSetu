import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import type { AuthUser } from "@/lib/session";

/**
 * Computes the SHG's current available funds (in paise):
 * captured buyer payments + member deposits - paid payouts - paid batch transfers.
 */
export async function getShgAvailableFunds(shgId: string): Promise<number> {
  const [payments, deposits, payouts, paidBatchItems] = await Promise.all([
    db.payment.aggregate({
      where: { order: { shgId }, status: { in: ["PAID", "CAPTURED"] } },
      _sum: { amountPaise: true },
    }),
    db.shgDeposit.aggregate({
      where: { shgId },
      _sum: { amountPaise: true },
    }),
    db.payout.aggregate({
      where: { order: { shgId }, status: "PAID" },
      _sum: { amountPaise: true },
    }),
    db.payoutBatchItem.aggregate({
      where: { batch: { shgId }, transferStatus: "PAID" },
      _sum: { netPaise: true },
    }),
  ]);

  const inflow = (payments._sum.amountPaise ?? 0) + (deposits._sum.amountPaise ?? 0);
  const outflow = (payouts._sum.amountPaise ?? 0) + (paidBatchItems._sum.netPaise ?? 0);
  return inflow - outflow;
}

export async function createDraftPayoutBatch(input: {
  shgId: string;
  periodStart: Date;
  periodEnd: Date;
  periodLabel: string;
  actor: AuthUser;
}) {
  if (input.actor.role !== "LEADER" || input.actor.shgId !== input.shgId) {
    throw new Error("NOT_FOUND");
  }
  if (input.periodEnd < input.periodStart) {
    throw new Error("INVALID_PERIOD");
  }

  const endExclusive = new Date(input.periodEnd);
  endExclusive.setHours(23, 59, 59, 999);

  const [entries, availableFundsPaise] = await Promise.all([
    db.taskUpdate.findMany({
      where: {
        status: "VERIFIED",
        order: { shgId: input.shgId },
        createdAt: { gte: input.periodStart, lte: endExclusive },
      },
      include: { order: { include: { quote: true } } },
    }),
    getShgAvailableFunds(input.shgId),
  ]);

  const byMember = new Map<string, { units: number; grossPaise: number }>();
  for (const entry of entries) {
    const lockedRate =
      entry.ratePaise > 0
        ? entry.ratePaise
        : Math.floor((entry.order.quote?.labourPaise ?? 0) / Math.max(1, entry.order.units));
    const prev = byMember.get(entry.memberId) ?? { units: 0, grossPaise: 0 };
    prev.units += entry.units;
    prev.grossPaise += entry.units * lockedRate;
    byMember.set(entry.memberId, prev);
  }

  if (byMember.size === 0) {
    throw new Error("NO_VERIFIED_WORK_IN_PERIOD");
  }

  const totalGrossPaise = Array.from(byMember.values()).reduce((s, r) => s + r.grossPaise, 0);

  const batch = await db.payoutBatch.create({
    data: {
      shgId: input.shgId,
      periodLabel: input.periodLabel,
      periodStart: input.periodStart,
      periodEnd: endExclusive,
      status: "DRAFT",
      totalGrossPaise,
      totalAdjPaise: 0,
      totalNetPaise: totalGrossPaise,
      availableFundsPaise,
      createdBy: input.actor.id,
      items: {
        create: Array.from(byMember.entries()).map(([memberId, row]) => ({
          memberId,
          units: row.units,
          grossPaise: row.grossPaise,
          adjustmentPaise: 0,
          netPaise: row.grossPaise,
          transferStatus: "PENDING",
        })),
      },
    },
    include: { items: true },
  });

  await audit(input.actor, "PAYOUT_BATCH_DRAFTED", "payout_batch", batch.id, {
    periodLabel: input.periodLabel,
    totalNetPaise: totalGrossPaise,
    availableFundsPaise,
  });

  return batch;
}

export async function addBatchAdjustment(input: {
  batchId: string;
  memberId: string;
  amountPaise: number;
  reason: string;
  actor: AuthUser;
}) {
  if (input.actor.role !== "LEADER" || !input.actor.shgId) throw new Error("NOT_FOUND");
  const reason = input.reason.trim();
  if (!reason) throw new Error("ADJUSTMENT_REASON_REQUIRED");
  if (!Number.isInteger(input.amountPaise) || input.amountPaise === 0) {
    throw new Error("AMOUNT_INVALID");
  }

  const batch = await db.payoutBatch.findUnique({ where: { id: input.batchId } });
  if (!batch || batch.shgId !== input.actor.shgId) throw new Error("NOT_FOUND");
  if (batch.status !== "DRAFT") {
    throw new Error("BLOCKED:batch is finalized; add adjustments in a new batch");
  }

  const item = await db.payoutBatchItem.findUnique({
    where: { batchId_memberId: { batchId: input.batchId, memberId: input.memberId } },
  });
  if (!item) throw new Error("MEMBER_NOT_IN_BATCH");
  if (item.netPaise + input.amountPaise < 0) {
    throw new Error("BLOCKED:adjustment would make member net payout negative");
  }

  await db.$transaction(async (tx) => {
    await tx.payoutAdjustment.create({
      data: {
        batchId: input.batchId,
        memberId: input.memberId,
        amountPaise: input.amountPaise,
        reason,
        authorizedBy: input.actor.id,
      },
    });
    await tx.payoutBatchItem.update({
      where: { id: item.id },
      data: {
        adjustmentPaise: item.adjustmentPaise + input.amountPaise,
        netPaise: item.netPaise + input.amountPaise,
      },
    });
    const allItems = await tx.payoutBatchItem.findMany({ where: { batchId: input.batchId } });
    const totalAdjPaise = allItems.reduce((s, r) => s + r.adjustmentPaise, 0);
    const totalNetPaise = allItems.reduce((s, r) => s + r.netPaise, 0);
    await tx.payoutBatch.update({
      where: { id: input.batchId },
      data: { totalAdjPaise, totalNetPaise },
    });
  });

  await audit(input.actor, "PAYOUT_ADJUSTMENT_ADDED", "payout_batch", input.batchId, {
    memberId: input.memberId,
    amountPaise: input.amountPaise,
    reason,
  });
}

export async function finalizePayoutBatch(input: { batchId: string; actor: AuthUser }) {
  if (input.actor.role !== "LEADER" || !input.actor.shgId) throw new Error("NOT_FOUND");
  const batch = await db.payoutBatch.findUnique({ where: { id: input.batchId } });
  if (!batch || batch.shgId !== input.actor.shgId) throw new Error("NOT_FOUND");
  if (batch.status !== "DRAFT") throw new Error("ALREADY");

  const availableFundsPaise = await getShgAvailableFunds(batch.shgId);
  if (batch.totalNetPaise > availableFundsPaise) {
    throw new Error("BLOCKED:insufficient available SHG funds");
  }

  const updated = await db.payoutBatch.update({
    where: { id: input.batchId },
    data: {
      status: "FINALIZED",
      availableFundsPaise,
      finalizedBy: input.actor.id,
      finalizedAt: new Date(),
    },
  });

  await audit(input.actor, "PAYOUT_BATCH_FINALIZED", "payout_batch", input.batchId, {
    totalNetPaise: batch.totalNetPaise,
    availableFundsPaise,
  });
  return updated;
}

export async function recordBatchTransferStatus(input: {
  itemId: string;
  status: "PAID" | "FAILED";
  utr?: string;
  paidAt?: Date;
  receiptUrl?: string;
  failureReason?: string;
  actor: AuthUser;
}) {
  if (input.actor.role !== "LEADER" || !input.actor.shgId) throw new Error("NOT_FOUND");
  const item = await db.payoutBatchItem.findUnique({
    where: { id: input.itemId },
    include: { batch: true },
  });
  if (!item || item.batch.shgId !== input.actor.shgId) throw new Error("NOT_FOUND");
  if (item.batch.status !== "FINALIZED") {
    throw new Error("BLOCKED:batch must be finalized before recording transfers");
  }

  if (input.status === "PAID") {
    const utr = (input.utr ?? "").trim();
    if (!utr) throw new Error("UTR_REQUIRED");
    const paidAt = input.paidAt ?? new Date();
    const updated = await db.payoutBatchItem.update({
      where: { id: item.id },
      data: {
        transferStatus: "PAID",
        utr,
        paidAt,
        receiptUrl: (input.receiptUrl ?? "").trim() || null,
        failureReason: null,
      },
    });
    await audit(input.actor, "MANUAL_TRANSFER_PAID", "payout_batch_item", item.id, {
      utr,
      netPaise: item.netPaise,
    });
    return updated;
  }

  const failureReason = (input.failureReason ?? "").trim();
  if (!failureReason) throw new Error("FAILURE_REASON_REQUIRED");
  const updated = await db.payoutBatchItem.update({
    where: { id: item.id },
    data: {
      transferStatus: "FAILED",
      failureReason,
    },
  });
  await audit(input.actor, "MANUAL_TRANSFER_FAILED", "payout_batch_item", item.id, {
    failureReason,
  });
  return updated;
}
