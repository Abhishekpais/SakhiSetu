import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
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
if (!baseUrl) throw new Error("DATABASE_URL must be set");

function testDatabaseUrl(): string {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  const url = new URL(baseUrl as string);
  url.searchParams.set("schema", "sakhisetu_e2e_test");
  return url.toString();
}

process.env.DATABASE_URL = testDatabaseUrl();
const prismaCli = fileURLToPath(new URL("../node_modules/prisma/build/index.js", import.meta.url));

let db: PrismaClient;
let orders: typeof import("@/lib/services/orders");
let money: typeof import("@/lib/services/money");
let ivrVotes: typeof import("@/lib/services/ivr-votes");
let pinLib: typeof import("@/lib/pin");
let razorpayLib: typeof import("@/integrations/razorpay");

let shgId = "";
let buyerId = "";
let buyerActor: AuthUser;
let paisActor: AuthUser;
let prajwalActor: AuthUser;
let vikasActor: AuthUser;
let opsActor: AuthUser;

const LEADER_PIN = "124567";

beforeAll(async () => {
  execFileSync(
    process.execPath,
    [prismaCli, "db", "push", "--skip-generate", "--accept-data-loss", "--force-reset"],
    { env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL }, stdio: "pipe" },
  );

  ({ db } = await import("@/lib/db"));
  orders = await import("@/lib/services/orders");
  money = await import("@/lib/services/money");
  ivrVotes = await import("@/lib/services/ivr-votes");
  pinLib = await import("@/lib/pin");
  razorpayLib = await import("@/integrations/razorpay");

  await db.policy.create({
    data: { id: "singleton", feePct: 5, quorumPct: 60, voteWindowHours: 24, valueLimitPaise: 5_000_000, marginPct: 20 },
  });

  const shg = await db.shg.create({
    data: {
      code: "SHG-0001",
      name: "SHG",
      village: "Bengaluru",
      bankAccount: "••••9251",
      bankIfsc: "SBIN0004821",
      activeMembers: 3,
    },
  });
  shgId = shg.id;

  const mkMember = async (
    loginId: string,
    memberNo: number,
    name: string,
    phone: string,
    role: "LEADER" | "MEMBER",
    pin: string,
  ): Promise<AuthUser> => {
    const pinHash = await pinLib.hashPin(pin);
    const u = await db.user.create({
      data: {
        role,
        loginId,
        pinHash,
        member: {
          create: {
            shgId,
            memberNo,
            name,
            phone,
            phoneMasked: `${phone.slice(0, 2)}••••••${phone.slice(-2)}`,
            pieceRateDesc: "Order labour per unit",
          },
        },
      },
      include: { member: true },
    });
    return {
      id: u.id,
      role,
      loginId,
      mustChangePin: false,
      displayName: name,
      memberId: u.member!.id,
      memberNo,
      shgId,
      shgCode: shg.code,
    };
  };

  paisActor = await mkMember("SHG-01", 1, "Pais", "6364759251", "LEADER", LEADER_PIN);
  prajwalActor = await mkMember("SHG-02", 2, "Prajwal", "6363606304", "MEMBER", "2345");
  vikasActor = await mkMember("SHG-03", 3, "Vikas", "7483649185", "MEMBER", "7654");

  const buyerUser = await db.user.create({
    data: {
      role: "BUYER",
      loginId: "BUY-SHG-01",
      pinHash: await pinLib.hashPin("135792"),
      buyer: { create: { code: "BUY-SHG-01", org: "Test Retail", contact: "Test Buyer" } },
    },
    include: { buyer: true },
  });
  buyerId = buyerUser.buyer!.id;
  buyerActor = {
    id: buyerUser.id,
    role: "BUYER",
    loginId: "BUY-SHG-01",
    mustChangePin: false,
    displayName: "Test Buyer",
    buyerId,
  };

  const opsUser = await db.user.create({
    data: {
      role: "OPS",
      loginId: "OPS-TEST-01",
      pinHash: await pinLib.hashPin("25803691"),
      opsStaff: { create: { code: "OPS-TEST-01", name: "Ops Tester" } },
    },
  });
  opsActor = { id: opsUser.id, role: "OPS", loginId: "OPS-TEST-01", mustChangePin: false, displayName: "Ops Tester" };
});

afterAll(async () => {
  await db?.$disconnect();
});

describe("Master E2E & Failure Simulation for SHG (Pais, Prajwal, Vikas)", () => {
  it("verifies hashed PINs and rejects invalid PINs", async () => {
    const paisUser = await db.user.findUniqueOrThrow({ where: { loginId: "SHG-01" } });
    expect(paisUser.pinHash).not.toContain(LEADER_PIN);
    expect(await pinLib.verifyPinHash(paisUser.pinHash, LEADER_PIN)).toBe(true);
    expect(await pinLib.verifyPinHash(paisUser.pinHash, "000000")).toBe(false);
  });

  it("rejects invalid order quantities and blocks rejected orders from voting/payment", async () => {
    await expect(
      orders.createOrder(
        buyerId,
        shgId,
        {
          title: "Invalid 0 qty",
          category: "HANDICRAFTS",
          units: 0,
          unitLabel: "pieces",
          dueAt: new Date(Date.now() + 7 * 86400_000),
          materialPaise: 10_000,
          labourPaise: 20_000,
          marginPct: 20,
        },
        buyerActor,
      ),
    ).rejects.toThrow("UNITS_INVALID");

    const rej = await orders.createOrder(
      buyerId,
      shgId,
      {
        title: "Order To Reject",
        category: "HANDICRAFTS",
        units: 10,
        unitLabel: "pieces",
        dueAt: new Date(Date.now() + 7 * 86400_000),
        materialPaise: 10_000,
        labourPaise: 20_000,
        marginPct: 20,
      },
      buyerActor,
    );
    await orders.rejectOrder(rej.id, "Capacity full", paisActor);
    const updated = await db.order.findUniqueOrThrow({ where: { id: rej.id } });
    expect(updated.status).toBe("VOTE_REJECTED");
    await expect(orders.openVote(rej.id, paisActor)).rejects.toThrow("BLOCKED");
  });

  it("runs complete 10-unit E2E flow with IVR voting, production, Razorpay signature verify, and auto-divided pay slips", async () => {
    const order = await orders.createOrder(
      buyerId,
      shgId,
      {
        title: "Handwoven Cotton Scarves",
        category: "GARMENTS",
        units: 10,
        unitLabel: "pieces",
        dueAt: new Date(Date.now() + 10 * 86400_000),
        materialPaise: 50_000,
        labourPaise: 100_000, // Rs 100 per piece * 10 = Rs 1000
        transportPaise: 0,
        marginPct: 20,
      },
      buyerActor,
    );

    await orders.sendSampleBatch(order.id, paisActor);
    await orders.approveSample(order.id, 40, buyerActor);

    const advPay = await money.startPayment(order.id, "ADVANCE", buyerActor);
    await money.markPaymentPaid(advPay.id, buyerActor, "pay_adv_test");

    await orders.openVote(order.id, paisActor);

    // Prajwal and Vikas vote YES via IVR simulator (digits 1)
    const ivr1 = await ivrVotes.saveIvrVote({ orderId: order.id, callerPhone: "6363606304", callId: "sim-1", digit: "1" });
    const ivr2 = await ivrVotes.saveIvrVote({ orderId: order.id, callerPhone: "7483649185", callId: "sim-2", digit: "1" });
    expect(ivr1.ballotRecorded).toBe(true);
    expect(ivr2.ballotRecorded).toBe(true);

    // Duplicate vote on dashboard by Prajwal must fail
    await expect(orders.castBallot(prajwalActor.memberId!, order.id, "NO", prajwalActor)).rejects.toThrow("ALREADY");

    // Pais votes YES on dashboard
    await orders.castBallot(paisActor.memberId!, order.id, "YES", paisActor);

    // Invalid IVR digit rejected
    await expect(ivrVotes.saveIvrVote({ orderId: order.id, callerPhone: "6364759251", callId: "sim-bad", digit: "9" })).rejects.toThrow("INVALID_DIGIT");

    const tally = await orders.closeVote(order.id, paisActor);
    expect(tally.passed).toBe(true);
    expect(tally.yes).toBe(3);

    // Allocate 10 units: Pais 4, Prajwal 3, Vikas 3
    await orders.allocateWork(
      order.id,
      [
        { memberId: paisActor.memberId!, units: 4, why: "Lead weaver" },
        { memberId: prajwalActor.memberId!, units: 3, why: "Member work" },
        { memberId: vikasActor.memberId!, units: 3, why: "Member work" },
      ],
      paisActor,
    );

    await orders.recordTaskUpdate({ memberId: paisActor.memberId!, orderId: order.id, units: 4, clientId: "e2e-p1" }, paisActor);
    await orders.recordTaskUpdate({ memberId: prajwalActor.memberId!, orderId: order.id, units: 3, clientId: "e2e-p2" }, prajwalActor);
    await orders.recordTaskUpdate({ memberId: vikasActor.memberId!, orderId: order.id, units: 3, clientId: "e2e-p3" }, vikasActor);

    await orders.markReadyForDelivery(order.id, paisActor);
    await orders.buyerApproveDelivery(order.id, buyerActor);

    // Razorpay signature verification check
    const balPay = await money.startPayment(order.id, "BALANCE", buyerActor);
    const rpOrderId = balPay.providerRef ?? "order_test_bal";
    const rpPaymentId = "pay_test_bal_999";
    const secret = process.env.RAZORPAY_KEY_SECRET ?? "";
    const validSig = createHmac("sha256", secret).update(`${rpOrderId}|${rpPaymentId}`).digest("hex");

    expect(razorpayLib.payments().verifyCheckoutSignature(rpOrderId, rpPaymentId, "bad_sig")).toBe(false);
    if (secret) {
      expect(razorpayLib.payments().verifyCheckoutSignature(rpOrderId, rpPaymentId, validSig)).toBe(true);
    }

    // Balance payment automatically divides worker pay slips according to units done!
    await money.markPaymentPaid(balPay.id, buyerActor, rpPaymentId);
    // Duplicate webhook / markPaymentPaid is idempotent
    await money.markPaymentPaid(balPay.id, buyerActor, rpPaymentId);

    const slips = await db.paySlip.findMany({ where: { orderId: order.id } });
    expect(slips).toHaveLength(3);
    const byMember = new Map(slips.map((s) => [s.memberId, s.amountPaise]));
    expect(byMember.get(paisActor.memberId!)).toBe(40_000); // 4 * 10,000
    expect(byMember.get(prajwalActor.memberId!)).toBe(30_000); // 3 * 10,000
    expect(byMember.get(vikasActor.memberId!)).toBe(30_000); // 3 * 10,000

    // Payout + Ops confirm closes order and marks slips PAID
    const payoutRes = await money.runPayout(order.id, LEADER_PIN, paisActor);
    expect(payoutRes.status).toBe("PROCESSING");
    await money.confirmPayout(payoutRes.payoutId!, "UTR_E2E_1001", "PAID", opsActor);

    const finalOrder = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(finalOrder.status).toBe("CLOSED");
    const paidSlips = await db.paySlip.findMany({ where: { orderId: order.id } });
    expect(paidSlips.every((s) => s.status === "PAID")).toBe(true);
  });

  it("enforces voting timeout when closesAt has passed", async () => {
    const order = await orders.createOrder(
      buyerId,
      shgId,
      {
        title: "Timeout Vote Order",
        category: "FOOD",
        units: 5,
        unitLabel: "packs",
        dueAt: new Date(Date.now() + 5 * 86400_000),
        materialPaise: 5_000,
        labourPaise: 10_000,
        marginPct: 20,
      },
      buyerActor,
    );
    await orders.sendSampleBatch(order.id, paisActor);
    await orders.approveSample(order.id, 30, buyerActor);
    await orders.openVote(order.id, paisActor);
    await db.vote.update({ where: { orderId: order.id }, data: { closesAt: new Date(Date.now() - 60_000) } });
    await expect(orders.castBallot(prajwalActor.memberId!, order.id, "YES", prajwalActor)).rejects.toThrow("VOTE_EXPIRED");
  });
});
