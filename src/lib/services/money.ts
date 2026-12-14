import { payments } from "@/integrations/razorpay";
import { payouts } from "@/integrations/razorpayx";
import { audit } from "../audit";
import { db } from "../db";
import { appendLedgerEvent } from "../ledger";
import { paySlipRows } from "../bill";
import { requireActionPin } from "../auth";
import type { AuthUser } from "../session";
import { payableUnitsForOrder } from "./orders";

export type PayoutGate = {
  votePassed: boolean;
  deliveryApproved: boolean;
  pinVerified: boolean;
  blockers: string[];
};

export function evaluatePayoutGate(input: {
  voteStatus: string | null;
  buyerApprovedDeliveryAt: Date | null;
  pinVerified: boolean;
}): PayoutGate {
  const votePassed = input.voteStatus === "PASSED";
  const deliveryApproved = Boolean(input.buyerApprovedDeliveryAt);
  const blockers: string[] = [];
  if (!votePassed) blockers.push("vote");
  if (!deliveryApproved) blockers.push("delivery");
  if (!input.pinVerified) blockers.push("pin");
  return { votePassed, deliveryApproved, pinVerified: input.pinVerified, blockers };
}

export async function startPayment(orderId: string, kind: "ADVANCE" | "BALANCE", actor: AuthUser) {
  const order = await db.order.findUnique({ where: { id: orderId }, include: { invoice: { include: { payments: true } } } });
  if (!order || !order.invoice) throw new Error("NOT_FOUND");
  const invoice = order.invoice;
  const amountPaise = kind === "ADVANCE" ? invoice.advancePaise : invoice.balancePaise;
  if (amountPaise <= 0) throw new Error("BLOCKED:nothing due");
  // The balance is only due once the buyer has approved the delivery.
  if (kind === "BALANCE" && !order.buyerApprovedDeliveryAt) throw new Error("BLOCKED:delivery not approved");
  const existing = invoice.payments.find((payment) => payment.kind === kind && payment.status === "PAID");
  if (existing) throw new Error("ALREADY");

  const idempotencyKey = `${kind.toLowerCase()}:${orderId}`;
  const adapter = payments();
  const created = await adapter.createPayment({
    amountPaise,
    receipt: `${order.code}-${kind}`,
    notes: { orderId, kind },
  });

  const payment = await db.payment.upsert({
    where: { idempotencyKey },
    update: { providerRef: created.providerOrderId, status: "CREATED" },
    create: {
      invoiceId: invoice.id,
      orderId,
      kind,
      amountPaise,
      provider: adapter.mode,
      providerRef: created.providerOrderId,
      status: "CREATED",
      idempotencyKey,
    },
  });
  await audit(actor, "PAYMENT_STARTED", "order", orderId, { kind, amountPaise });
  return payment;
}

/** Mock checkout completion: recorded in the ledger, never edits an old entry. */
export async function markPaymentPaid(paymentId: string, actor: AuthUser | null, providerRef?: string) {
  const payment = await db.payment.findUnique({
    where: { id: paymentId },
    include: { order: { include: { shg: true, invoice: true, quote: true } } },
  });
  if (!payment) throw new Error("NOT_FOUND");
  if (payment.status === "PAID") return payment; // idempotent

  await db.$transaction([
    db.payment.update({ where: { id: paymentId }, data: { status: "PAID", providerRef: providerRef ?? payment.providerRef } }),
  ]);

  const invoice = payment.order.invoice;
  if (invoice) {
    const paidKinds = await db.payment.findMany({ where: { invoiceId: invoice.id, status: "PAID" } });
    const advancePaid = paidKinds.some((row) => row.kind === "ADVANCE");
    const balancePaid = paidKinds.some((row) => row.kind === "BALANCE");
    await db.invoice.update({
      where: { id: invoice.id },
      data: { status: balancePaid ? "PAID" : advancePaid ? "ADVANCE_PAID" : "DRAFT" },
    });
  }

  await appendLedgerEvent({
    shgId: payment.order.shgId,
    orderId: payment.orderId,
    kind: payment.kind === "ADVANCE" ? "ADVANCE_RECEIVED" : "BALANCE_RECEIVED",
    amountPaise: payment.amountPaise,
    memo: `${payment.kind} from buyer for ${payment.order.code}`,
    createdBy: actor?.id,
  });

  if (payment.kind === "BALANCE" && payment.order.quote && payment.order.units > 0) {
    const slips = await createPaySlips(
      payment.orderId,
      payment.order.quote.labourPaise,
      payment.order.units,
      actor,
    );
    await audit(actor, "AUTO_DIVIDED_BY_WORK", "order", payment.orderId, {
      slips,
      labourPaise: payment.order.quote.labourPaise,
    });
  }

  await audit(actor, "PAYMENT_RECEIVED", "order", payment.orderId, { kind: payment.kind, amountPaise: payment.amountPaise });
  return payment;
}

/**
 * The payout debit for an order that has not been reversed yet. A failed
 * payout appends a CORRECTION that points at its PAYOUT_SENT event, so a retry
 * can add a fresh debit without ever debiting the group twice.
 */
async function unreversedPayoutDebit(orderId: string) {
  const [debits, corrections] = await Promise.all([
    db.ledgerEvent.findMany({ where: { orderId, kind: "PAYOUT_SENT" }, select: { id: true, amountPaise: true } }),
    db.ledgerEvent.findMany({
      where: { orderId, kind: "CORRECTION", correctsId: { not: null } },
      select: { correctsId: true },
    }),
  ]);
  const corrected = new Set(corrections.map((row) => row.correctsId));
  return debits.find((debit) => !corrected.has(debit.id)) ?? null;
}

/** One outstanding PAYOUT_SENT debit per order, however many attempts it takes. */
async function recordPayoutDebit(input: {
  shgId: string;
  orderId: string;
  code: string;
  amountPaise: number;
  actor: AuthUser | null;
}): Promise<void> {
  if (await unreversedPayoutDebit(input.orderId)) return;
  await appendLedgerEvent({
    shgId: input.shgId,
    orderId: input.orderId,
    kind: "PAYOUT_SENT",
    amountPaise: -input.amountPaise,
    memo: `Payout to SHG account for ${input.code}`,
    createdBy: input.actor?.id,
  });
}

export type PayoutResult = {
  status: "BLOCKED" | "PAID" | "PROCESSING";
  blockers: string[];
  payoutId?: string;
  slips?: number;
};

/**
 * Payout to the SHG account. Needs a passed vote, buyer delivery approval and
 * the leader's PIN. The idempotency key makes retries safe, and the ledger
 * split into pay slips happens once.
 */
export async function runPayout(orderId: string, pin: string, actor: AuthUser): Promise<PayoutResult> {
  const order = await db.order.findUnique({
    where: { id: orderId },
    include: { shg: true, vote: true, invoice: true, paySlips: true, quote: true },
  });
  if (!order) throw new Error("NOT_FOUND");

  // The PIN is collected below by requireActionPin, so the pre-check covers the
  // two state gates (vote + delivery) only.
  const gate = evaluatePayoutGate({
    voteStatus: order.vote?.status ?? null,
    buyerApprovedDeliveryAt: order.buyerApprovedDeliveryAt,
    pinVerified: true,
  });
  if (gate.blockers.length > 0) {
    await audit(actor, "PAYOUT_BLOCKED", "order", orderId, { blockers: gate.blockers });
    return { status: "BLOCKED", blockers: gate.blockers };
  }

  // Money action: re-ask the PIN inside the session.
  await requireActionPin(actor, pin);

  const idempotencyKey = `payout:${orderId}`;
  const existing = await db.payout.findUnique({ where: { idempotencyKey } });
  if (existing && existing.status === "PAID") {
    return { status: "PAID", blockers: [], payoutId: existing.id, slips: order.paySlips.length };
  }
  // A payout already with the bank must not be sent twice; wait for confirmation.
  if (existing && existing.status === "PROCESSING") {
    return { status: "PROCESSING", blockers: [], payoutId: existing.id, slips: order.paySlips.length };
  }

  const adapter = payouts();
  const amountPaise = order.pricePaise; // platform keeps its fee; members + margin come to the SHG

  const payout = existing
    ? await db.payout.update({
        where: { id: existing.id },
        data: { attempts: { increment: 1 }, status: "PROCESSING" },
      })
    : await db.payout.create({
        data: {
          orderId,
          amountPaise,
          account: order.shg.bankAccount,
          provider: adapter.mode,
          status: "PROCESSING",
          idempotencyKey,
          attempts: 1,
        },
      });

  let providerRef: string | null = null;
  try {
    const result = await adapter.createPayout({
      amountPaise,
      accountNumber: order.shg.bankAccount.replace(/\D/g, ""),
      ifsc: order.shg.bankIfsc,
      idempotencyKey,
      referenceId: order.code,
      narration: `SakhiSetu ${order.code}`,
    });
    providerRef = result.providerRef;

    await db.payout.update({
      where: { id: payout.id },
      data: { providerRef: result.providerRef, status: "PROCESSING", failureReason: null },
    });
  } catch (error) {
    await db.payout.update({
      where: { id: payout.id },
      data: { status: "FAILED", failureReason: error instanceof Error ? error.message : "provider error" },
    });
    await audit(actor, "PAYOUT_FAILED", "order", orderId, { payoutId: payout.id });
    throw new Error("PAYOUT_FAILED");
  }

  const slips = await createPaySlips(orderId, order.quote?.labourPaise ?? 0, order.units, actor);

  await recordPayoutDebit({
    shgId: order.shgId,
    orderId,
    code: order.code,
    amountPaise,
    actor,
  });

  await audit(actor, "PAYOUT_SENT", "order", orderId, { amountPaise, payoutId: payout.id, slips });

  if (adapter.mode === "mock") {
    await confirmPayout(payout.id, providerRef, "PAID", actor);
    return { status: "PAID", blockers: [], payoutId: payout.id, slips };
  }

  return { status: "PROCESSING", blockers: [], payoutId: payout.id, slips };
}

/** Member pay = verified units × piece rate. Never reduced by the platform fee. */
export async function createPaySlips(orderId: string, labourPaise: number, orderUnits: number, actor: AuthUser | null) {
  const unitsByMember = await payableUnitsForOrder(orderId);
  const rows = paySlipRows(unitsByMember, labourPaise, orderUnits);
  const ratePaise = rows[0]?.ratePaise ?? 0;
  let count = 0;

  for (const row of rows) {
    await db.paySlip.upsert({
      where: { orderId_memberId: { orderId, memberId: row.memberId } },
      // A slip stays PENDING until the bank confirms the payout.
      update: { units: row.units, ratePaise: row.ratePaise, amountPaise: row.amountPaise },
      create: {
        orderId,
        memberId: row.memberId,
        units: row.units,
        ratePaise: row.ratePaise,
        amountPaise: row.amountPaise,
        status: "PENDING",
      },
    });
    count += 1;
  }
  if (count > 0) {
    await audit(actor, "PAY_SLIPS_CREATED", "order", orderId, { count, ratePaise });
  }
  return count;
}

/**
 * Confirms a PROCESSING payout (webhook or Ops reconciliation). Idempotent.
 *
 * A failure reverses its ledger debit with a CORRECTION event and removes the
 * unpaid pay slips, because no money moved. A retry recreates the slips and
 * records a fresh debit only after the first one was reversed, so the group is
 * never debited twice. A late success after a failed attempt restores exactly
 * one debit and the slips it had removed.
 */
export async function confirmPayout(payoutId: string, providerRef: string | null, status: "PAID" | "FAILED", actor: AuthUser | null) {
  const payout = await db.payout.findUnique({
    where: { id: payoutId },
    include: { order: { include: { quote: true } } },
  });
  if (!payout) throw new Error("NOT_FOUND");
  if (payout.status === "PAID") return payout;
  if (payout.status === status) {
    if (providerRef && providerRef !== payout.providerRef) {
      await db.payout.update({ where: { id: payoutId }, data: { providerRef } });
    }
    return payout;
  }

  await db.payout.update({
    where: { id: payoutId },
    data: { status, providerRef: providerRef ?? payout.providerRef },
  });

  if (status === "PAID") {
    await db.order.update({ where: { id: payout.orderId }, data: { status: "CLOSED" } });
    // If an earlier attempt failed, its debit was reversed; the bank's late
    // confirmation has to put exactly one debit back.
    await recordPayoutDebit({
      shgId: payout.order.shgId,
      orderId: payout.orderId,
      code: payout.order.code,
      amountPaise: payout.amountPaise,
      actor,
    });
    // A failed attempt removed the pending slips; recreate them from the same
    // verified units and labour budget so members still see their pay.
    if ((await db.paySlip.count({ where: { orderId: payout.orderId } })) === 0) {
      await createPaySlips(payout.orderId, payout.order.quote?.labourPaise ?? 0, payout.order.units, actor);
    }
    await db.paySlip.updateMany({ where: { orderId: payout.orderId }, data: { status: "PAID" } });
  } else {
    const debit = await unreversedPayoutDebit(payout.orderId);
    if (debit) {
      await appendLedgerEvent({
        shgId: payout.order.shgId,
        orderId: payout.orderId,
        kind: "CORRECTION",
        amountPaise: Math.abs(debit.amountPaise),
        memo: `Payout failed for ${payout.order.code}; ledger debit reversed`,
        correctsId: debit.id,
        createdBy: actor?.id,
      });
    }
    // No money moved: no member should be shown a pending pay slip for it.
    await db.paySlip.deleteMany({ where: { orderId: payout.orderId, status: { not: "PAID" } } });
  }

  await audit(actor, "PAYOUT_CONFIRMED", "order", payout.orderId, { status, providerRef });
  return payout;
}
