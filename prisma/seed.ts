/**
 * Seed data: one SHG with 12 members (member 1 is the leader), one buyer, one
 * Ops pair, four orders across the flow, voice scripts and the policy row.
 *
 * Run with: npm run db:seed
 * Demo PINs are documented in NOTES.md — this script never prints them.
 */
import { createHmac } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { hash } from "@node-rs/argon2";
import { PrismaClient } from "@prisma/client";

if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)="?(.*?)"?$/);
    if (match && match[1] && !process.env[match[1]]) process.env[match[1]] = match[2];
  }
}

const db = new PrismaClient();
const PEPPER = process.env.PIN_PEPPER ?? "";
if (!PEPPER) throw new Error("PIN_PEPPER is required to seed");

async function pin(pinValue: string): Promise<string> {
  const peppered = createHmac("sha256", PEPPER).update(pinValue, "utf8").digest("base64");
  // @node-rs/argon2 hashes with Argon2id by default.
  return hash(peppered, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
}

function quote(materialPaise: number, labourPaise: number, marginPct: number, feePct = 5) {
  const cost = materialPaise + labourPaise;
  const price = Math.ceil((cost * 100) / (100 - marginPct));
  const fee = Math.round((price * feePct) / 100);
  return { cost, price, fee, total: price + fee, margin: price - cost };
}

async function main() {
  // Clear in dependency order so the seed is re-runnable.
  await db.$transaction([
    db.session.deleteMany(),
    db.auditLog.deleteMany(),
    db.approval.deleteMany(),
    db.pinReset.deleteMany(),
    db.ivrVote.deleteMany(),
    db.ballot.deleteMany(),
    db.vote.deleteMany(),
    db.taskUpdate.deleteMany(),
    db.handoff.deleteMany(),
    db.qualityCheck.deleteMany(),
    db.allocation.deleteMany(),
    db.payoutAdjustment.deleteMany(),
    db.payoutBatchItem.deleteMany(),
    db.payoutBatch.deleteMany(),
    db.shgDeposit.deleteMany(),
    db.paySlip.deleteMany(),
    db.payment.deleteMany(),
    db.payout.deleteMany(),
    db.invoice.deleteMany(),
    db.quote.deleteMany(),
    db.dispute.deleteMany(),
    db.minute.deleteMany(),
    db.ledgerEvent.deleteMany(),
    db.bulkEnquiry.deleteMany(),
    db.product.deleteMany(),
    db.shgExpense.deleteMany(),
    db.rawMaterialRequest.deleteMany(),
    db.memberTraining.deleteMany(),
    db.opportunity.deleteMany(),
    db.order.deleteMany(),
    db.webhookEvent.deleteMany(),
    db.voiceScript.deleteMany(),
    db.policy.deleteMany(),
    db.member.deleteMany(),
    db.buyer.deleteMany(),
    db.opsStaff.deleteMany(),
    db.user.deleteMany(),
    db.shg.deleteMany(),
  ]);

  await db.policy.create({
    data: {
      id: "singleton",
      feePct: 5,
      quorumPct: 60,
      voteWindowHours: 24,
      valueLimitPaise: 5_000_000,
      marginPct: 20,
    },
  });

  const shg = await db.shg.create({
    data: {
      code: "KA-0412",
      name: "Shakti Mahila Sangha",
      village: "Hosur",
      bankName: "State Bank of India",
      bankAccountHolder: "Shakti Mahila Sangha",
      bankAccount: "••••4821",
      bankIfsc: "SBIN0004821",
      upiId: "shaktimahila@sbi",
      activeMembers: 12,
      startedYear: 2020,
      ratingSum: 44,
      ratingCount: 10,
    },
  });

  const memberPins: Record<string, string> = {
    "KA-0412-01": "246813",
  };
  const names = [
    "Lakshmi Devi",
    "Sunita Bai",
    "Radha Kumari",
    "Meena Sharma",
    "Geeta Patel",
    "Anita Reddy",
    "Kavita Singh",
    "Shanti Devi",
    "Rekha Kumari",
    "Pushpa Bai",
    "Mala Verma",
    "Sarita Devi",
  ];

  for (let index = 0; index < names.length; index += 1) {
    const memberNo = index + 1;
    const loginId = `KA-0412-${String(memberNo).padStart(2, "0")}`;
    const phone = `98765432${String(memberNo).padStart(2, "0")}`;
    const role = memberNo === 1 ? "LEADER" : "MEMBER";
    const pinValue = memberPins[loginId] ?? "4821";

    const created = await db.user.create({
      data: {
        role,
        loginId,
        pinHash: await pin(pinValue),
        member: {
          create: {
            shgId: shg.id,
            memberNo,
            name: names[index] as string,
            phone,
            phoneMasked: `${phone.slice(0, 2)}••••••${phone.slice(-2)}`,
            phoneType: [4, 8, 10, 11].includes(memberNo) ? "KEYPAD" : "SMARTPHONE",
            pieceRateDesc: "Order labour per unit",
          },
        },
      },
      include: { member: true },
    });
    if (!created.member) throw new Error("member create failed");
  }

  const buyerUser = await db.user.create({
    data: {
      role: "BUYER",
      loginId: "BUY-CRAFT-01",
      pinHash: await pin("135792"),
      buyer: { create: { code: "BUY-CRAFT-01", org: "Ananya Traders", contact: "Ananya Iyer" } },
    },
    include: { buyer: true },
  });
  if (!buyerUser.buyer) throw new Error("buyer create failed");

  for (const [code, name, pinValue] of [
    ["OPS-01", "Divya Nair", "25803691"],
    ["OPS-02", "Ravi Menon", "14703692"],
  ] as const) {
    await db.user.create({
      data: {
        role: "OPS",
        loginId: code,
        pinHash: await pin(pinValue),
        opsStaff: { create: { code, name, approver: true } },
      },
    });
  }

  const members = await db.member.findMany({ where: { shgId: shg.id }, orderBy: { memberNo: "asc" } });

  async function createOrder(input: {
    code: string;
    title: string;
    category?: string;
    units: number;
    material: number;
    labour: number;
    status: string;
    deliveryApproved?: boolean;
  }) {
    const amounts = quote(input.material, input.labour, 20);
    // A sample-stage order has nothing due yet: the buyer fixes the advance
    // (30-50%) only when approving the sample.
    const advancePaise = input.status === "SAMPLE_PENDING" ? 0 : Math.round((amounts.total * 30) / 100);
    return db.order.create({
      data: {
        code: input.code,
        shgId: shg.id,
        buyerId: buyerUser.buyer!.id,
        title: input.title,
        category: input.category ?? "GARMENTS",
        units: input.units,
        unitLabel: "pieces",
        dueAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
        status: input.status,
        marginPct: 20,
        feePct: 5,
        pricePaise: amounts.price,
        feePaise: amounts.fee,
        totalPaise: amounts.total,
        transportPaise: 0,
        sampleStatus: input.status === "SAMPLE_PENDING" ? "SENT" : "APPROVED",
        sampleSentAt: input.status === "SAMPLE_PENDING" ? new Date() : null,
        advancePct: 30,
        sampleApprovedAt: input.status === "SAMPLE_PENDING" ? null : new Date(),
        buyerApprovedDeliveryAt: input.deliveryApproved ? new Date() : null,
        deliveredAt: input.deliveryApproved ? new Date() : null,
        quote: {
          create: {
            materialPaise: input.material,
            labourPaise: input.labour,
            transportPaise: 0,
            marginPct: 20,
            marginPaise: amounts.margin,
            pricePaise: amounts.price,
            feePct: 5,
            feePaise: amounts.fee,
            totalPaise: amounts.total,
            formula: `price = (material + labour) / (1 - 20%) = ${amounts.price} paise; total = price + 5% fee = ${amounts.total} paise`,
          },
        },
        invoice: {
          create: {
            subtotalPaise: amounts.price,
            materialPaise: input.material,
            labourPaise: input.labour,
            transportPaise: 0,
            marginPaise: amounts.margin,
            productPaise: input.labour + amounts.margin,
            feePaise: amounts.fee,
            totalPaise: amounts.total,
            advancePaise,
            balancePaise: amounts.total - advancePaise,
            status: "DRAFT",
          },
        },
      },
    });
  }

  // 1. Waiting for the buyer to approve the sample.
  await createOrder({
    code: "ORD-1001",
    title: "Cotton tote bags",
    units: 120,
    material: 1_200_000,
    labour: 900_000,
    status: "SAMPLE_PENDING",
  });

  // 2. Vote running: 6 yes, 2 no, 4 silent.
  const voting = await createOrder({
    code: "ORD-1002",
    title: "Block-print dupattas",
    units: 80,
    material: 1_600_000,
    labour: 1_200_000,
    status: "VOTING",
  });
  const vote = await db.vote.create({
    data: {
      orderId: voting.id,
      quorumPct: 60,
      requiresTwoThirds: false,
      closesAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      status: "OPEN",
    },
  });
  for (let index = 1; index <= 8; index += 1) {
    const member = members[index];
    if (!member) continue;
    await db.ballot.create({
      data: { voteId: vote.id, memberId: member.id, choice: index <= 6 ? "YES" : "NO" },
    });
  }

  // 3. In production: members see work on Today and can update units.
  const production = await createOrder({
    code: "ORD-1005",
    title: "Handloom table runners",
    units: 150,
    material: 1_000_000,
    labour: 750_000,
    status: "IN_PRODUCTION",
  });
  await db.vote.create({
    data: {
      orderId: production.id,
      quorumPct: 60,
      requiresTwoThirds: false,
      closesAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      closedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      status: "PASSED",
      reason: "PASSED",
    },
  });
  for (const member of members.slice(1, 11)) {
    await db.allocation.create({
      data: { orderId: production.id, memberId: member.id, units: 15, why: "Loom free this week and quality is steady" },
    });
  }
  const prodInvoice = await db.invoice.findUnique({ where: { orderId: production.id } });
  if (prodInvoice) {
    await db.invoice.update({ where: { id: prodInvoice.id }, data: { status: "ADVANCE_PAID" } });
    await db.payment.create({
      data: {
        invoiceId: prodInvoice.id,
        orderId: production.id,
        kind: "ADVANCE",
        amountPaise: prodInvoice.advancePaise,
        provider: "mock",
        providerRef: "mock_order_seed_prod_advance",
        status: "PAID",
        idempotencyKey: `advance:${production.id}`,
      },
    });
    await db.ledgerEvent.create({
      data: {
        shgId: shg.id,
        orderId: production.id,
        kind: "ADVANCE_RECEIVED",
        amountPaise: prodInvoice.advancePaise,
        memo: `ADVANCE from buyer for ${production.code}`,
      },
    });
  }

  // 4. Delivered and vote passed: ready for a gated payout.
  const delivered = await createOrder({
    code: "ORD-1003",
    title: "Millet snack boxes",
    category: "FOOD",
    units: 200,
    material: 1_000_000,
    labour: 800_000,
    status: "DELIVERED",
    deliveryApproved: true,
  });
  await db.vote.create({
    data: {
      orderId: delivered.id,
      quorumPct: 60,
      requiresTwoThirds: false,
      closesAt: new Date(Date.now() - 60 * 60 * 1000),
      closedAt: new Date(Date.now() - 60 * 60 * 1000),
      status: "PASSED",
      reason: "PASSED",
    },
  });
  for (const member of members.slice(1, 11)) {
    await db.allocation.create({
      data: { orderId: delivered.id, memberId: member.id, units: 20, why: "Skilled at this product and free this week" },
    });
    await db.taskUpdate.create({
      data: {
        clientId: `seed-${delivered.code}-${member.id}`,
        orderId: delivered.id,
        memberId: member.id,
        units: 20,
        ratePaise: 4000,
        status: "VERIFIED",
      },
    });
    await db.paySlip.create({
      data: {
        orderId: delivered.id,
        memberId: member.id,
        units: 20,
        ratePaise: 4000,
        amountPaise: 20 * 4000,
        status: "PENDING",
      },
    });
  }
  const deliveredInvoice = await db.invoice.findUnique({ where: { orderId: delivered.id } });
  if (deliveredInvoice) {
    await db.invoice.update({ where: { id: deliveredInvoice.id }, data: { status: "ADVANCE_PAID" } });
    await db.payment.create({
      data: {
        invoiceId: deliveredInvoice.id,
        orderId: delivered.id,
        kind: "ADVANCE",
        amountPaise: deliveredInvoice.advancePaise,
        provider: "mock",
        providerRef: "mock_order_seed_advance",
        status: "PAID",
        idempotencyKey: `advance:${delivered.id}`,
      },
    });
    await db.ledgerEvent.create({
      data: {
        shgId: shg.id,
        orderId: delivered.id,
        kind: "ADVANCE_RECEIVED",
        amountPaise: deliveredInvoice.advancePaise,
        memo: `ADVANCE from buyer for ${delivered.code}`,
      },
    });
  }

  // 5. Closed and paid: pay slips visible to members.
  const closed = await createOrder({
    code: "ORD-1004",
    title: "Dokra craft keychains",
    category: "HANDICRAFTS",
    units: 60,
    material: 400_000,
    labour: 600_000,
    status: "CLOSED",
    deliveryApproved: true,
  });
  await db.vote.create({
    data: {
      orderId: closed.id,
      quorumPct: 60,
      requiresTwoThirds: false,
      closesAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
      closedAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
      status: "PASSED",
      reason: "PASSED",
    },
  });
  const closedInvoice = await db.invoice.findUnique({ where: { orderId: closed.id } });
  if (closedInvoice) {
    await db.invoice.update({ where: { id: closedInvoice.id }, data: { status: "PAID" } });
    await db.payment.createMany({
      data: [
        {
          invoiceId: closedInvoice.id,
          orderId: closed.id,
          kind: "ADVANCE",
          amountPaise: closedInvoice.advancePaise,
          provider: "mock",
          providerRef: "mock_order_seed_c_advance",
          status: "PAID",
          idempotencyKey: `advance:${closed.id}`,
        },
        {
          invoiceId: closedInvoice.id,
          orderId: closed.id,
          kind: "BALANCE",
          amountPaise: closedInvoice.balancePaise,
          provider: "mock",
          providerRef: "mock_order_seed_c_balance",
          status: "PAID",
          idempotencyKey: `balance:${closed.id}`,
        },
      ],
    });
  }
  const closedRate = Math.floor(600_000 / 60);
  for (const member of members.slice(1, 7)) {
    await db.allocation.create({
      data: { orderId: closed.id, memberId: member.id, units: 10, why: "Craft experience" },
    });
    await db.taskUpdate.create({
      data: {
        clientId: `seed-${closed.code}-${member.id}`,
        orderId: closed.id,
        memberId: member.id,
        units: 10,
        ratePaise: 10000,
        status: "VERIFIED",
      },
    });
    await db.paySlip.create({
      data: {
        orderId: closed.id,
        memberId: member.id,
        units: 10,
        ratePaise: closedRate,
        amountPaise: 10 * closedRate,
        status: "PAID",
      },
    });
  }
  // Order-level settlement covers material + margin (₹6,500); member labour (₹6,000) is distributed via PayoutBatch below so funds never double-count.
  const orderMaterialMarginPaise = closed.pricePaise - 600_000;
  await db.payout.create({
    data: {
      orderId: closed.id,
      amountPaise: orderMaterialMarginPaise,
      account: shg.bankAccount,
      provider: "mock",
      providerRef: "mock_pout_seed",
      status: "PAID",
      idempotencyKey: `payout:${closed.id}`,
      attempts: 1,
    },
  });
  await db.ledgerEvent.createMany({
    data: [
      {
        shgId: shg.id,
        orderId: closed.id,
        kind: "ADVANCE_RECEIVED",
        amountPaise: closedInvoice?.advancePaise ?? 0,
        memo: `ADVANCE from buyer for ${closed.code}`,
      },
      {
        shgId: shg.id,
        orderId: closed.id,
        kind: "BALANCE_RECEIVED",
        amountPaise: closedInvoice?.balancePaise ?? 0,
        memo: `BALANCE from buyer for ${closed.code}`,
      },
      {
        shgId: shg.id,
        orderId: closed.id,
        kind: "PAYOUT_SENT",
        amountPaise: -orderMaterialMarginPaise,
        memo: `Material & margin settlement for ${closed.code}`,
      },
    ],
  });

  // Seed a finalized + paid PayoutBatch for ORD-1004 so Leader Payouts, Available Funds, and Member Pay match exactly.
  const closedAvailableBeforeBatch =
    (deliveredInvoice?.advancePaise ?? 0) + (closedInvoice?.totalPaise ?? 0) + 1_000_000 - orderMaterialMarginPaise;
  const closedBatch = await db.payoutBatch.create({
    data: {
      shgId: shg.id,
      periodLabel: "Nov 2026 Cycle",
      periodStart: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000),
      periodEnd: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
      status: "FINALIZED",
      availableFundsPaise: closedAvailableBeforeBatch,
      totalGrossPaise: 600_000,
      totalAdjPaise: 0,
      totalNetPaise: 600_000,
      createdBy: members[0]!.name,
      finalizedBy: members[0]!.name,
      finalizedAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
    },
  });
  for (const member of members.slice(1, 7)) {
    await db.payoutBatchItem.create({
      data: {
        batchId: closedBatch.id,
        memberId: member.id,
        units: 10,
        grossPaise: 10 * closedRate,
        adjustmentPaise: 0,
        netPaise: 10 * closedRate,
        transferStatus: "PAID",
        utr: `UTR20261201${String(member.memberNo).padStart(4, "0")}`,
        paidAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
      },
    });
  }

  // Seed SHG member deposits so available funds, ledger & member QR deposit history match.
  await db.shgDeposit.createMany({
    data: [
      {
        shgId: shg.id,
        memberId: members[1]!.id,
        amountPaise: 500_000,
        method: "UPI_QR",
        reference: "UPI612019801",
        note: "Monthly SHG savings contribution",
      },
      {
        shgId: shg.id,
        memberId: members[6]!.id,
        amountPaise: 500_000,
        method: "UPI_QR",
        reference: "UPI612019802",
        note: "Monthly SHG savings contribution",
      },
    ],
  });
  await db.ledgerEvent.createMany({
    data: [
      {
        shgId: shg.id,
        memberId: members[1]!.id,
        kind: "SHG_DEPOSIT",
        amountPaise: 500_000,
        memo: "SHG deposit via UPI_QR (UPI612019801) · Monthly SHG savings contribution",
      },
      {
        shgId: shg.id,
        memberId: members[6]!.id,
        kind: "SHG_DEPOSIT",
        amountPaise: 500_000,
        memo: "SHG deposit via UPI_QR (UPI612019802) · Monthly SHG savings contribution",
      },
      {
        shgId: shg.id,
        kind: "PAYOUT_SENT",
        amountPaise: -600_000,
        memo: "Period payout batch Nov 2026 Cycle transfers to 6 members",
      },
    ],
  });

  for (const [locale, text] of [
    ["en", "Press 1 to confirm your work. Press 2 if the number is wrong."],
    ["hi", "अपना काम पक्का करने के लिए 1 दबाएँ। संख्या ग़लत हो तो 2 दबाएँ।"],
    ["kn", "ನಿಮ್ಮ ಕೆಲಸ ದೃಢಪಡಿಸಲು 1 ಒತ್ತಿ. ಸಂಖ್ಯೆ ತಪ್ಪಿದ್ದರೆ 2 ಒತ್ತಿ."],
  ] as const) {
    await db.voiceScript.create({ data: { key: "confirm_task", locale, text } });
  }
  await db.voiceScript.create({
    data: {
      key: "reset_pin",
      locale: "en",
      text: "Your temporary PIN has been reset. Please set a new PIN after signing in.",
    },
  });

  await db.product.createMany({
    data: [
      {
        shgId: shg.id,
        name: "Handloom Cotton Kurta",
        category: "GARMENTS",
        description: "Breathable 100% handspun cotton kurta stitched by Shakti Mahila Sangha artisans.",
        materialSpec: "60s count organic cotton, natural dye",
        imageUrl: "/images/sample-inspection.jpg",
        unitLabel: "piece",
        materialPaise: 18000,
        labourPaise: 14000,
        packagingPaise: 1500,
        transportPaise: 1500,
        overheadPaise: 1000,
        marginPct: 20,
        pricePaise: 45000,
        stockQty: 120,
        moq: 20,
        rawMaterials: "Organic cotton fabric (1.8m/pc), wooden buttons, cotton thread",
        active: true,
      },
      {
        shgId: shg.id,
        name: "Cold-Pressed Groundnut & Spice Box",
        category: "FOOD",
        description: "Hygienically packed village-made spice & roasted millet gift hamper.",
        materialSpec: "Food-grade kraft box, FSSAI batch-labelled",
        imageUrl: "/images/login-hero.jpg",
        unitLabel: "box",
        materialPaise: 12000,
        labourPaise: 6000,
        packagingPaise: 2500,
        transportPaise: 1500,
        overheadPaise: 500,
        marginPct: 20,
        pricePaise: 28125,
        stockQty: 80,
        moq: 15,
        rawMaterials: "Whole spices, millets, kraft boxes, moisture-barrier pouches",
        active: true,
      },
      {
        shgId: shg.id,
        name: "Handwoven Banana-Fibre Tote",
        category: "HANDICRAFTS",
        description: "Eco-friendly handwoven tote bag with reinforced cotton handles.",
        materialSpec: "Sun-dried banana fibre + canvas lining",
        unitLabel: "piece",
        materialPaise: 9000,
        labourPaise: 11000,
        packagingPaise: 1000,
        transportPaise: 1000,
        overheadPaise: 500,
        marginPct: 20,
        pricePaise: 28125,
        stockQty: 65,
        moq: 25,
        rawMaterials: "Banana fibre yarn, cotton canvas lining, brass rivets",
        active: true,
      },
    ],
  });

  await db.shgExpense.createMany({
    data: [
      {
        shgId: shg.id,
        category: "RAW_MATERIAL",
        description: "Bulk organic cotton yarn & fabric rolls (150m)",
        amountPaise: 240_000,
        recordedBy: members[0]!.name,
      },
      {
        shgId: shg.id,
        category: "PACKAGING",
        description: "Biodegradable kraft boxes & printed SHG labels",
        amountPaise: 45_000,
        recordedBy: members[0]!.name,
      },
      {
        shgId: shg.id,
        category: "TRANSPORT",
        description: "Tempo delivery to Bengaluru Craft Collective",
        amountPaise: 32_000,
        recordedBy: members[0]!.name,
      },
    ],
  });

  await db.rawMaterialRequest.createMany({
    data: [
      {
        shgId: shg.id,
        materialName: "60s Organic Cotton Fabric",
        quantity: 200,
        unit: "metres",
        estimatedUnitPaise: 11000,
        supplierName: "Hassan Weavers Co-op",
        supplierPhone: "+919845011223",
        status: "POOLED",
        notes: "Pooled across 2 garment orders for 12% bulk discount",
        requestedBy: members[0]!.name,
      },
      {
        shgId: shg.id,
        materialName: "Food-grade Kraft Gift Boxes",
        quantity: 100,
        unit: "boxes",
        estimatedUnitPaise: 2200,
        supplierName: "Mysuru Eco Pack",
        supplierPhone: "+919845099887",
        status: "NEEDED",
        notes: "Needed before next festival hamper dispatch",
        requestedBy: members[1]!.name,
      },
    ],
  });

  await db.opportunity.createMany({
    data: [
      {
        kind: "EXHIBITION",
        title: "Saras Aajeevika Mela — Bengaluru Stall Allocation",
        organizer: "NRLM / Karnataka SRLM",
        location: "Bengaluru, Karnataka",
        deadlineAt: new Date(Date.now() + 18 * 86400_000),
        url: "https://aajeevika.gov.in",
        summary: "Subsidized exhibition stalls for registered women SHGs producing handloom, spices, and handicrafts.",
        isSample: true,
        active: true,
      },
      {
        kind: "GOVT_TENDER",
        title: "District School Uniform Stitching — Block Bulk Tender",
        organizer: "Department of School Education",
        location: "Hassan District",
        deadlineAt: new Date(Date.now() + 12 * 86400_000),
        url: "https://gem.gov.in",
        summary: "Collective SHG stitching opportunity for 2,500 cotton uniforms with guaranteed 30% advance.",
        isSample: true,
        active: true,
      },
      {
        kind: "TRAINING",
        title: "Digital Bookkeeping & ONDC Packaging Workshop",
        organizer: "RSETI / SakhiSetu Training Cell",
        location: "Online + District Centre",
        deadlineAt: new Date(Date.now() + 25 * 86400_000),
        summary: "Free 2-day workshop on unit costing, FSSAI/handloom labelling, and digital payments.",
        isSample: true,
        active: true,
      },
    ],
  });

  await db.auditLog.create({
    data: { actorRole: "SYSTEM", action: "SEED_LOADED", target: "shg", targetId: shg.id },
  });

  console.log("Seeded SHG", shg.code, "with", members.length, "members and 5 orders.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
