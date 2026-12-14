/**
 * End-to-end money flow against a real PostgreSQL schema:
 *
 *   sample sent -> buyer approves at 40% -> advance paid -> vote passes ->
 *   work allocated and verified -> quality gate -> buyer approves delivery ->
 *   balance paid -> leader payout (PROCESSING, slips PENDING) -> Ops confirms
 *   the bank reference (PAID, order CLOSED, slips PAID)
 *
 * It runs in its own schema (default `sakhisetu_test`, override with
 * TEST_DATABASE_URL) so the demo database is never read or written.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import type { AuthUser } from "@/lib/session";

function loadEnv() {
  if (!existsSync(".env")) return;
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)="?(.*?)"?$/);
    if (match?.[1] && !process.env[match[1]]) process.env[match[1]] = match[2];
  }
}
loadEnv();

const baseUrl = process.env.DATABASE_URL;
if (!baseUrl) throw new Error("DATABASE_URL must be set to run the money flow test");

/** A dedicated schema keeps the demo data out of the test's way. */
function testDatabaseUrl(): string {
  const explicit = process.env.TEST_DATABASE_URL;
  if (explicit) return explicit;
  const url = new URL(baseUrl as string);
  url.searchParams.set("schema", "sakhisetu_test");
  return url.toString();
}

const TEST_DATABASE_URL = testDatabaseUrl();
// Every module that touches the database reads DATABASE_URL when the Prisma
// client is constructed, so this must happen before the dynamic imports below.
process.env.DATABASE_URL = TEST_DATABASE_URL;

const prismaCli = fileURLToPath(new URL("../node_modules/prisma/build/index.js", import.meta.url));

function must<T>(value: T | null | undefined, message: string): T {
  if (value === null || value === undefined) throw new Error(message);
  return value;
}

let db: PrismaClient;
let orders: typeof import("@/lib/services/orders");
let money: typeof import("@/lib/services/money");
let bill: typeof import("@/lib/bill");
let formatRupees: (paise: number) => string;

let shgId = "";
let orderId = "";
let invoiceId = "";
let payoutId = "";
let failedOrderId = "";
let failedPayoutId = "";
let leaderActor: AuthUser;
let buyerActor: AuthUser;
let opsActor: AuthUser;
const memberRows: { id: string; actor: AuthUser }[] = [];

const LABOUR = 800_000;
const MATERIAL = 1_200_000;
const TRANSPORT = 50_000;
const UNITS = 16;
const UNITS_EACH = 2;
const ADVANCE_PCT = 40;
const LEADER_PIN = "246813";

/** Drives a fresh order all the way to "delivered and ready for a payout". */
async function createDeliveredOrder(title: string): Promise<string> {
  const order = await orders.createOrder(
    must(buyerActor.buyerId, "buyer id"),
    shgId,
    {
      title,
      category: "GARMENTS",
      units: UNITS,
      unitLabel: "pieces",
      dueAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
      materialPaise: MATERIAL,
      labourPaise: LABOUR,
      transportPaise: TRANSPORT,
      marginPct: 20,
    },
    buyerActor,
  );
  await orders.sendSampleBatch(order.id, leaderActor);
  await orders.approveSample(order.id, ADVANCE_PCT, buyerActor);
  await orders.openVote(order.id, leaderActor);
  for (const voter of [leaderActor, ...memberRows.slice(0, 4).map((row) => row.actor)]) {
    await orders.castBallot(must(voter.memberId, "member id"), order.id, "YES", voter);
  }
  await orders.closeVote(order.id, leaderActor);
  await orders.allocateWork(
    order.id,
    [
      { memberId: must(leaderActor.memberId, "leader member id"), units: UNITS_EACH, why: "Available this week" },
      ...memberRows.map((row) => ({ memberId: row.id, units: UNITS_EACH, why: "Available this week" })),
    ],
    leaderActor,
  );
  for (const worker of [leaderActor, ...memberRows.map((row) => row.actor)]) {
    const memberId = must(worker.memberId, "worker member id");
    await orders.recordTaskUpdate(
      { memberId, orderId: order.id, units: UNITS_EACH, clientId: `test-${order.id}-${memberId}` },
      worker,
    );
  }
  await orders.markReadyForDelivery(order.id, leaderActor);
  await orders.buyerApproveDelivery(order.id, buyerActor);
  return order.id;
}

beforeAll(async () => {
  try {
    execFileSync(
      process.execPath,
      [prismaCli, "db", "push", "--skip-generate", "--accept-data-loss", "--force-reset"],
      { env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL }, stdio: "pipe" },
    );
  } catch (error) {
    const output =
      error && typeof error === "object" && "stderr" in error
        ? String((error as { stderr?: Buffer }).stderr ?? "")
        : "";
    throw new Error(
      `Could not prepare the test schema at ${TEST_DATABASE_URL}. ` +
        `Is PostgreSQL running? ${output}`.trim(),
    );
  }

  ({ db } = await import("@/lib/db"));
  const { hashPin } = await import("@/lib/pin");
  orders = await import("@/lib/services/orders");
  money = await import("@/lib/services/money");
  bill = await import("@/lib/bill");
  ({ formatRupees } = await import("@/lib/money"));

  await db.policy.create({
    data: { id: "singleton", feePct: 5, quorumPct: 60, voteWindowHours: 24, valueLimitPaise: 5_000_000, marginPct: 20 },
  });

  const shg = await db.shg.create({
    data: {
      code: "TEST-0001",
      name: "Test Mahila Sangha",
      village: "Testpur",
      bankAccount: "••••4821",
      bankIfsc: "HDFC0001234",
      activeMembers: 8,
    },
  });
  shgId = shg.id;

  // The same PIN for every member means one Argon2 hash can be reused.
  const leaderPinHash = await hashPin(LEADER_PIN);
  const memberPinHash = await hashPin("4821");

  const leader = await db.user.create({
    data: {
      role: "LEADER",
      loginId: "TEST-0001-01",
      pinHash: leaderPinHash,
      member: {
        create: {
          shgId,
          memberNo: 1,
          name: "Test Leader",
          phone: "9000000001",
          phoneMasked: "90••••••01",
          pieceRateDesc: "Order labour per unit",
        },
      },
    },
    include: { member: true },
  });
  leaderActor = {
    id: leader.id,
    role: "LEADER",
    loginId: leader.loginId,
    mustChangePin: false,
    displayName: "Test Leader",
    memberId: must(leader.member, "leader member").id,
    memberNo: 1,
    shgId,
    shgCode: shg.code,
  };

  for (let memberNo = 2; memberNo <= 8; memberNo += 1) {
    const name = `Test Member ${memberNo}`;
    const user = await db.user.create({
      data: {
        role: "MEMBER",
        loginId: `TEST-0001-${String(memberNo).padStart(2, "0")}`,
        pinHash: memberPinHash,
        member: {
          create: {
            shgId,
            memberNo,
            name,
            phone: `90000000${String(memberNo).padStart(2, "0")}`,
            phoneMasked: `90••••••${String(memberNo).padStart(2, "0")}`,
            pieceRateDesc: "Order labour per unit",
          },
        },
      },
      include: { member: true },
    });
    memberRows.push({
      id: must(user.member, `member ${memberNo}`).id,
      actor: {
        id: user.id,
        role: "MEMBER",
        loginId: user.loginId,
        mustChangePin: false,
        displayName: name,
        memberId: must(user.member, `member ${memberNo}`).id,
        memberNo,
        shgId,
        shgCode: shg.code,
      },
    });
  }

  const buyerUser = await db.user.create({
    data: {
      role: "BUYER",
      loginId: "TEST-BUY-01",
      pinHash: await hashPin("135792"),
      buyer: { create: { code: "TEST-BUY-01", org: "Test Traders", contact: "Test Buyer" } },
    },
    include: { buyer: true },
  });
  const buyer = must(buyerUser.buyer, "buyer");
  buyerActor = {
    id: buyerUser.id,
    role: "BUYER",
    loginId: buyerUser.loginId,
    mustChangePin: false,
    displayName: buyer.org,
    buyerId: buyer.id,
  };

  const opsUser = await db.user.create({
    data: {
      role: "OPS",
      loginId: "TEST-OPS-01",
      pinHash: await hashPin("25803691"),
      opsStaff: { create: { code: "TEST-OPS-01", name: "Test Ops", approver: true } },
    },
    include: { opsStaff: true },
  });
  opsActor = {
    id: opsUser.id,
    role: "OPS",
    loginId: opsUser.loginId,
    mustChangePin: false,
    displayName: "Test Ops",
    opsStaffId: must(opsUser.opsStaff, "ops staff").id,
    opsApprover: true,
  };

  const order = await orders.createOrder(
    buyer.id,
    shg.id,
    {
      title: "Cotton tote bags",
      category: "GARMENTS",
      units: UNITS,
      unitLabel: "pieces",
      dueAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
      materialPaise: MATERIAL,
      labourPaise: LABOUR,
      transportPaise: TRANSPORT,
      marginPct: 20,
    },
    buyerActor,
  );
  orderId = order.id;
  invoiceId = must(await db.invoice.findUnique({ where: { orderId } }), "invoice").id;
}, 120_000);

afterAll(async () => {
  await db?.$disconnect();
});

describe("sample approval and buyer money", () => {
  it("starts with no advance due before the sample is approved", async () => {
    const order = must(await db.order.findUnique({ where: { id: orderId }, include: { invoice: true, quote: true } }), "order");
    const invoice = must(order.invoice, "invoice");
    const quote = must(order.quote, "quote");

    expect(order.status).toBe("SAMPLE_PENDING");
    expect(order.sampleStatus).toBe("NOT_SENT");
    expect(invoice.advancePaise).toBe(0);
    expect(invoice.balancePaise).toBe(invoice.totalPaise);
    expect(invoice.status).toBe("DRAFT");

    // The quote is the single source of truth for every portal's bill.
    expect(quote.pricePaise).toBe(2_562_500);
    expect(quote.feePaise).toBe(128_125);
    expect(quote.totalPaise).toBe(2_690_625);
    expect(quote.marginPaise).toBe(512_500);
    expect(quote.pricePaise + quote.feePaise).toBe(quote.totalPaise);
    expect(quote.materialPaise + quote.labourPaise + quote.transportPaise + quote.marginPaise).toBe(quote.pricePaise);
  });

  it("fixes the advance at 40% only once the buyer approves the sample", async () => {
    await expect(orders.approveSample(orderId, ADVANCE_PCT, buyerActor)).rejects.toThrow("BLOCKED:sample not sent");

    await orders.sendSampleBatch(orderId, leaderActor);
    await orders.approveSample(orderId, ADVANCE_PCT, buyerActor);

    const order = must(await db.order.findUnique({ where: { id: orderId }, include: { invoice: true } }), "order");
    const invoice = must(order.invoice, "invoice");

    expect(order.status).toBe("SAMPLE_APPROVED");
    expect(order.sampleStatus).toBe("APPROVED");
    expect(order.advancePct).toBe(ADVANCE_PCT);
    expect(invoice.advancePaise).toBe(1_076_250);
    expect(invoice.balancePaise).toBe(1_614_375);
    expect(invoice.advancePaise + invoice.balancePaise).toBe(invoice.totalPaise);
  });

  it("records the advance payment against the invoice and the ledger", async () => {
    const created = await money.startPayment(orderId, "ADVANCE", buyerActor);
    expect(created.amountPaise).toBe(1_076_250);
    await money.markPaymentPaid(created.id, buyerActor, "mock_pay_advance");

    const invoice = must(await db.invoice.findUnique({ where: { id: invoiceId } }), "invoice");
    expect(invoice.status).toBe("ADVANCE_PAID");

    const ledger = await db.ledgerEvent.findMany({ where: { orderId } });
    expect(ledger).toHaveLength(1);
    expect(ledger[0]?.kind).toBe("ADVANCE_RECEIVED");
    expect(ledger[0]?.amountPaise).toBe(1_076_250);
  });
});

describe("vote, work and delivery", () => {
  it("moves through vote, allocation and delivery readiness", async () => {
    await orders.openVote(orderId, leaderActor);
    const voters = [leaderActor, ...memberRows.slice(0, 4).map((row) => row.actor)];
    for (const voter of voters) {
      await orders.castBallot(must(voter.memberId, "member id"), orderId, "YES", voter);
    }
    const tally = await orders.closeVote(orderId, leaderActor);
    expect(tally.passed).toBe(true);

    await orders.allocateWork(
      orderId,
      [
        { memberId: must(leaderActor.memberId, "leader member id"), units: UNITS_EACH, why: "Available this week" },
        ...memberRows.map((row) => ({ memberId: row.id, units: UNITS_EACH, why: "Available this week" })),
      ],
      leaderActor,
    );
    for (const worker of [leaderActor, ...memberRows.map((row) => row.actor)]) {
      const memberId = must(worker.memberId, "worker member id");
      await orders.recordTaskUpdate(
        { memberId, orderId, units: UNITS_EACH, clientId: `test-${memberId}` },
        worker,
      );
    }

    await orders.markReadyForDelivery(orderId, leaderActor);

    const order = must(await db.order.findUnique({ where: { id: orderId } }), "order");
    expect(order.status).toBe("DELIVERY_PENDING");
  });

  it("refuses the balance and the payout before the buyer approves delivery", async () => {
    await expect(money.startPayment(orderId, "BALANCE", buyerActor)).rejects.toThrow("BLOCKED:delivery not approved");

    const result = await money.runPayout(orderId, LEADER_PIN, leaderActor);
    expect(result.status).toBe("BLOCKED");
    expect(result.blockers).toEqual(["delivery"]);
    expect(await db.payout.count({ where: { orderId } })).toBe(0);
    expect(await db.paySlip.count({ where: { orderId } })).toBe(0);
  });

  it("accepts the balance only after delivery approval and marks the invoice paid", async () => {
    await orders.buyerApproveDelivery(orderId, buyerActor);

    const created = await money.startPayment(orderId, "BALANCE", buyerActor);
    expect(created.amountPaise).toBe(1_614_375);
    await money.markPaymentPaid(created.id, buyerActor, "mock_pay_balance");

    const invoice = must(await db.invoice.findUnique({ where: { id: invoiceId } }), "invoice");
    const payments = await db.payment.findMany({ where: { orderId, status: "PAID" } });
    expect(invoice.status).toBe("PAID");
    expect(payments.reduce((sum, row) => sum + row.amountPaise, 0)).toBe(2_690_625);

    const paid = bill.paidFromPayments(payments);
    expect(paid.advancePaid).toBe(true);
    expect(paid.balancePaid).toBe(true);
    expect(paid.paidPaise).toBe(invoice.totalPaise);
  });
});

describe("leader payout and Ops confirmation", () => {
  it("pays the group price with the platform fee kept back, and leaves slips pending", async () => {
    const result = await money.runPayout(orderId, LEADER_PIN, leaderActor);
    expect(result.status).toBe("PROCESSING");
    expect(result.slips).toBe(8);
    payoutId = must(result.payoutId, "payout id");

    const payout = must(await db.payout.findUnique({ where: { id: payoutId } }), "payout");
    const order = must(await db.order.findUnique({ where: { id: orderId }, include: { quote: true } }), "order");
    const quote = must(order.quote, "quote");
    expect(payout.amountPaise).toBe(quote.pricePaise);
    expect(payout.amountPaise).toBe(2_562_500); // total minus the fee
    expect(payout.status).toBe("PROCESSING");

    const slips = await db.paySlip.findMany({ where: { orderId } });
    expect(slips).toHaveLength(8);
    expect(slips.every((slip) => slip.status === "PENDING")).toBe(true);
    expect(slips.every((slip) => slip.units === UNITS_EACH && slip.ratePaise === 50_000)).toBe(true);
    expect(slips.reduce((sum, slip) => sum + slip.amountPaise, 0)).toBe(LABOUR);
    expect(slips[0]?.amountPaise).toBe(100_000);

    // The group is not yet paid and the order is not closed until the bank confirms.
    expect(order.status).toBe("DELIVERED");
    const ledger = await db.ledgerEvent.findMany({ where: { orderId } });
    expect(ledger.find((row) => row.kind === "PAYOUT_SENT")?.amountPaise).toBe(-2_562_500);

    // A second request while the bank is still processing must not pay twice.
    const again = await money.runPayout(orderId, LEADER_PIN, leaderActor);
    expect(again.status).toBe("PROCESSING");
    expect(await db.payout.count({ where: { orderId } })).toBe(1);
  });

  it("confirms with the Ops bank reference, closing the order and paying every slip", async () => {
    await money.confirmPayout(payoutId, "UTR-TEST-0001", "PAID", opsActor);

    const payout = must(await db.payout.findUnique({ where: { id: payoutId } }), "payout");
    const order = must(await db.order.findUnique({ where: { id: orderId }, include: { invoice: true, quote: true } }), "order");
    const invoice = must(order.invoice, "invoice");
    const quote = must(order.quote, "quote");
    const slips = await db.paySlip.findMany({ where: { orderId } });
    const ledger = await db.ledgerEvent.findMany({ where: { orderId } });

    expect(payout.status).toBe("PAID");
    expect(payout.providerRef).toBe("UTR-TEST-0001");
    expect(order.status).toBe("CLOSED");
    expect(slips.every((slip) => slip.status === "PAID")).toBe(true);

    // Bill lines add up on every portal's copy of the same quote.
    const lines = bill.billFromQuote(quote);
    expect(bill.billBalances(lines)).toBe(true);
    expect(lines.materialPaise).toBe(MATERIAL);
    expect(lines.transportPaise).toBe(TRANSPORT);
    expect(lines.productPaise).toBe(LABOUR + 512_500);
    expect(lines.productPaise + lines.materialPaise + lines.transportPaise).toBe(lines.pricePaise);
    expect(lines.pricePaise + lines.feePaise).toBe(lines.totalPaise);

    // Invoice mirror of the quote.
    expect(invoice.productPaise).toBe(lines.productPaise);
    expect(invoice.materialPaise).toBe(MATERIAL);
    expect(invoice.transportPaise).toBe(TRANSPORT);
    expect(invoice.totalPaise).toBe(2_690_625);

    // Ledger: money in from the buyer minus the payout is exactly the fee.
    expect(ledger.reduce((sum, row) => sum + row.amountPaise, 0)).toBe(quote.feePaise);
    expect(quote.feePaise).toBe(128_125);
    expect(formatRupees(quote.feePaise)).toBe("₹1,281.25");
    expect(formatRupees(slips[0]?.amountPaise ?? 0)).toBe("₹1,000.00");

    // Confirming twice (webhook + Ops reconcile) changes nothing.
    await money.confirmPayout(payoutId, "UTR-TEST-0001", "PAID", opsActor);
    expect(await db.payout.count({ where: { orderId } })).toBe(1);
    expect(await db.ledgerEvent.count({ where: { orderId, kind: "PAYOUT_SENT" } })).toBe(1);
    expect((await db.paySlip.findMany({ where: { orderId } })).every((slip) => slip.status === "PAID")).toBe(true);

    const replays = await money.runPayout(orderId, LEADER_PIN, leaderActor);
    expect(replays.status).toBe("PAID");
    expect(await db.payout.count({ where: { orderId } })).toBe(1);
  });
});

describe("failed payout, retry and confirmation", () => {
  it("reverses the ledger debit and clears pending slips when the bank fails the payout", async () => {
    failedOrderId = await createDeliveredOrder("Failed payout tote bags");
    const started = await money.runPayout(failedOrderId, LEADER_PIN, leaderActor);
    expect(started.status).toBe("PROCESSING");
    failedPayoutId = must(started.payoutId, "payout id");

    const sends = await db.ledgerEvent.findMany({ where: { orderId: failedOrderId, kind: "PAYOUT_SENT" } });
    expect(sends).toHaveLength(1);
    const debitId = must(sends[0], "debit").id;
    expect(await db.paySlip.count({ where: { orderId: failedOrderId } })).toBe(8);

    await money.confirmPayout(failedPayoutId, "BANK-REF-FAILED", "FAILED", opsActor);

    const failed = must(await db.payout.findUnique({ where: { id: failedPayoutId } }), "payout");
    expect(failed.status).toBe("FAILED");

    const reversal = must(
      await db.ledgerEvent.findFirst({ where: { orderId: failedOrderId, kind: "CORRECTION" } }),
      "reversal",
    );
    expect(reversal.amountPaise).toBe(2_562_500);
    expect(reversal.correctsId).toBe(debitId);

    const ledger = await db.ledgerEvent.findMany({ where: { orderId: failedOrderId } });
    expect(ledger.reduce((sum, row) => sum + row.amountPaise, 0)).toBe(0);
    expect(await db.paySlip.count({ where: { orderId: failedOrderId } })).toBe(0);
    expect(must(await db.order.findUnique({ where: { id: failedOrderId } }), "order").status).toBe("DELIVERED");

    // A repeated failure confirmation must not reverse the debit twice.
    await money.confirmPayout(failedPayoutId, "BANK-REF-FAILED", "FAILED", opsActor);
    expect(await db.ledgerEvent.count({ where: { orderId: failedOrderId, kind: "CORRECTION" } })).toBe(1);
    expect(await db.paySlip.count({ where: { orderId: failedOrderId } })).toBe(0);
  });

  it("retries as a new attempt with one net debit, and pays slips only on confirmation", async () => {
    const retry = await money.runPayout(failedOrderId, LEADER_PIN, leaderActor);
    expect(retry.status).toBe("PROCESSING");
    expect(retry.payoutId).toBe(failedPayoutId);
    expect(retry.slips).toBe(8);

    const sends = await db.ledgerEvent.findMany({ where: { orderId: failedOrderId, kind: "PAYOUT_SENT" } });
    expect(sends).toHaveLength(2); // the reversed first debit and the retry
    const ledger = await db.ledgerEvent.findMany({ where: { orderId: failedOrderId } });
    expect(ledger.reduce((sum, row) => sum + row.amountPaise, 0)).toBe(-2_562_500);

    const slips = await db.paySlip.findMany({ where: { orderId: failedOrderId } });
    expect(slips).toHaveLength(8);
    expect(slips.every((slip) => slip.status === "PENDING")).toBe(true);
    expect(slips.reduce((sum, slip) => sum + slip.amountPaise, 0)).toBe(LABOUR);

    const retried = must(await db.payout.findUnique({ where: { id: failedPayoutId } }), "payout");
    expect(retried.attempts).toBe(2);
    expect(must(await db.order.findUnique({ where: { id: failedOrderId } }), "order").status).toBe("DELIVERED");

    await money.confirmPayout(failedPayoutId, "UTR-RETRY-0001", "PAID", opsActor);

    const paidSlips = await db.paySlip.findMany({ where: { orderId: failedOrderId } });
    expect(paidSlips).toHaveLength(8);
    expect(paidSlips.every((slip) => slip.status === "PAID")).toBe(true);

    const finalLedger = await db.ledgerEvent.findMany({ where: { orderId: failedOrderId } });
    expect(finalLedger.reduce((sum, row) => sum + row.amountPaise, 0)).toBe(-2_562_500);
    expect(await db.ledgerEvent.count({ where: { orderId: failedOrderId, kind: "CORRECTION" } })).toBe(1);

    const confirmed = must(await db.payout.findUnique({ where: { id: failedPayoutId } }), "payout");
    expect(confirmed.status).toBe("PAID");
    expect(confirmed.providerRef).toBe("UTR-RETRY-0001");
    expect(must(await db.order.findUnique({ where: { id: failedOrderId } }), "order").status).toBe("CLOSED");
  });

  it("restores one debit and the slips when the bank confirms a failed payout without a retry", async () => {
    const lateOrderId = await createDeliveredOrder("Late bank confirmation");
    const started = await money.runPayout(lateOrderId, LEADER_PIN, leaderActor);
    expect(started.status).toBe("PROCESSING");
    const payout = must(await db.payout.findFirst({ where: { orderId: lateOrderId } }), "payout");

    await money.confirmPayout(payout.id, "BANK-REF-FAILED", "FAILED", opsActor);
    expect(await db.paySlip.count({ where: { orderId: lateOrderId } })).toBe(0);

    await money.confirmPayout(payout.id, "UTR-LATE-0001", "PAID", opsActor);

    const sends = await db.ledgerEvent.findMany({ where: { orderId: lateOrderId, kind: "PAYOUT_SENT" } });
    expect(sends).toHaveLength(2);
    const ledger = await db.ledgerEvent.findMany({ where: { orderId: lateOrderId } });
    expect(ledger.reduce((sum, row) => sum + row.amountPaise, 0)).toBe(-2_562_500);

    const slips = await db.paySlip.findMany({ where: { orderId: lateOrderId } });
    expect(slips).toHaveLength(8);
    expect(slips.every((slip) => slip.status === "PAID")).toBe(true);
    expect(must(await db.order.findUnique({ where: { id: lateOrderId } }), "order").status).toBe("CLOSED");
  });
});
