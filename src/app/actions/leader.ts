"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { errorCode, flashUrl } from "@/lib/flash";
import { db } from "@/lib/db";
import {
  allocateWork,
  closeVote,
  createOrder,
  markReadyForDelivery,
  openVote,
  recordTaskUpdate,
  reviewTaskUpdate,
  sendSampleBatch,
  verifyHandoff,
} from "@/lib/services/orders";
import type { Category } from "@/lib/types";
import {
  addBatchAdjustment,
  createDraftPayoutBatch,
  finalizePayoutBatch,
  recordBatchTransferStatus,
} from "@/lib/services/payout-batches";
import { rupeesToPaise } from "@/lib/money";
import { runPayout } from "@/lib/services/money";
import { calculateSmartPrice } from "@/lib/services/pricing";
import { openDispute, settleDispute } from "@/lib/services/disputes";
import { sendMemberMessages } from "@/lib/services/messages";

function orderPath(orderId: string) {
  return `/leader/orders/${orderId}`;
}

export async function sendMemberSmsAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  const memberIds = formData.getAll("memberIds").map((value) => String(value));
  const body = String(formData.get("body") ?? "");
  let target: string;
  try {
    const result = await sendMemberMessages({ actor: user, memberIds, body });
    target = flashUrl("/leader/messages", { ok: result.failed > 0 ? "smsPartial" : "smsSent" });
  } catch (error) {
    target = flashUrl("/leader/messages", { err: errorCode(error) });
  }
  redirect(target);
}

export async function sendSampleAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  const orderId = String(formData.get("orderId") ?? "");
  let target: string;
  try {
    await sendSampleBatch(orderId, user);
    target = flashUrl(orderPath(orderId), { ok: "sampleSent" });
  } catch (error) {
    target = flashUrl(orderPath(orderId), { err: errorCode(error) });
  }
  redirect(target);
}

export async function openVoteAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  const orderId = String(formData.get("orderId") ?? "");
  let target: string;
  try {
    await openVote(orderId, user);
    target = flashUrl(`/leader/messages?orderId=${encodeURIComponent(orderId)}&purpose=vote`, { ok: "voteOpen" });
  } catch (error) {
    target = flashUrl(orderPath(orderId), { err: errorCode(error) });
  }
  redirect(target);
}

export async function closeVoteAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  const orderId = String(formData.get("orderId") ?? "");
  let target: string;
  try {
    const tally = await closeVote(orderId, user);
    target = flashUrl(orderPath(orderId), { ok: `vote_${tally.passed ? "passed" : "rejected"}` });
  } catch (error) {
    target = flashUrl(orderPath(orderId), { err: errorCode(error) });
  }
  redirect(target);
}

export async function allocateAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  const orderId = String(formData.get("orderId") ?? "");
  let target: string;
  try {
    const members = await db.member.findMany({ where: { shgId: user.shgId ?? "", active: true } });
    // Every member is submitted, including zero: a zero is how the leader
    // takes someone off the order.
    const rows = members.map((member) => ({
      memberId: member.id,
      units: Number(formData.get(`units_${member.id}`) ?? 0),
      why: String(formData.get(`why_${member.id}`) ?? "Available this week"),
    }));
    const allocated = await db.allocation.count({ where: { orderId } });
    if (allocated === 0 && rows.every((row) => row.units === 0)) throw new Error("BLOCKED:no units entered");
    await allocateWork(orderId, rows, user);
    target = flashUrl(orderPath(orderId), { ok: "allocated" });
  } catch (error) {
    target = flashUrl(orderPath(orderId), { err: errorCode(error) });
  }
  redirect(target);
}

export async function verifyHandoffAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  const orderId = String(formData.get("orderId") ?? "");
  const handoffId = String(formData.get("handoffId") ?? "");
  const units = Number(formData.get("units") ?? 0);
  let target: string;
  try {
    await verifyHandoff(handoffId, units, user);
    target = flashUrl(orderPath(orderId), { ok: "handoffVerified" });
  } catch (error) {
    target = flashUrl(orderPath(orderId), { err: errorCode(error) });
  }
  redirect(target);
}

export async function markReadyAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  const orderId = String(formData.get("orderId") ?? "");
  let target: string;
  try {
    await markReadyForDelivery(orderId, user);
    target = flashUrl(orderPath(orderId), { ok: "readyForDelivery" });
  } catch (error) {
    target = flashUrl(orderPath(orderId), { err: errorCode(error) });
  }
  redirect(target);
}

export async function saveMinutesAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  const orderId = String(formData.get("orderId") ?? "");
  const text = String(formData.get("text") ?? "").trim();
  const consent = formData.get("consent") === "on";
  let target: string;
  try {
    if (!text) throw new Error("TITLE_REQUIRED");
    if (!user.shgId) throw new Error("NOT_FOUND");
    await db.minute.create({
      data: { shgId: user.shgId, orderId, text, spoken: true, consent, createdBy: user.id },
    });
    target = flashUrl(orderPath(orderId), { ok: "minutesSaved" });
  } catch (error) {
    target = flashUrl(orderPath(orderId), { err: errorCode(error) });
  }
  redirect(target);
}

export async function runPayoutAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  const orderId = String(formData.get("orderId") ?? "");
  const pin = String(formData.get("pin") ?? "");
  let target: string;
  try {
    const result = await runPayout(orderId, pin, user);
    target =
      result.status === "BLOCKED"
        ? flashUrl(orderPath(orderId), { err: `BLOCKED:${result.blockers.join(", ")}` })
        : flashUrl(orderPath(orderId), { ok: "payoutSent" });
  } catch (error) {
    target = flashUrl(orderPath(orderId), { err: errorCode(error) });
  }
  redirect(target);
}

export async function raiseDisputeAction(formData: FormData): Promise<void> {
  const user = await requireRole(["LEADER", "BUYER"]);
  const orderId = String(formData.get("orderId") ?? "");
  const reason = String(formData.get("reason") ?? "");
  let target: string;
  try {
    await openDispute(orderId, reason, user);
    target = flashUrl(user.role === "LEADER" ? "/leader/disputes" : "/buyer/disputes", { ok: "disputeOpen" });
  } catch (error) {
    target = flashUrl(user.role === "LEADER" ? "/leader/disputes" : "/buyer/disputes", { err: errorCode(error) });
  }
  redirect(target);
}

export async function settleDisputeAction(formData: FormData): Promise<void> {
  const user = await requireRole(["LEADER", "BUYER"]);
  const disputeId = String(formData.get("disputeId") ?? "");
  const resolution = String(formData.get("resolution") ?? "");
  let target: string;
  try {
    await settleDispute(disputeId, resolution, user);
    target = flashUrl(user.role === "LEADER" ? "/leader/disputes" : "/buyer/disputes", { ok: "disputeSettled" });
  } catch (error) {
    target = flashUrl(user.role === "LEADER" ? "/leader/disputes" : "/buyer/disputes", { err: errorCode(error) });
  }
  redirect(target);
}


export async function saveShgBankAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  let target: string;
  try {
    if (!user.shgId) throw new Error("NOT_FOUND");
    const bankAccountHolder = String(formData.get("bankAccountHolder") ?? "").trim();
    const bankName = String(formData.get("bankName") ?? "").trim();
    const bankAccount = String(formData.get("bankAccount") ?? "").trim();
    const bankIfsc = String(formData.get("bankIfsc") ?? "").trim().toUpperCase();
    const upiId = String(formData.get("upiId") ?? "").trim();

    if (!bankAccount || !bankIfsc) {
      throw new Error("BANK_DETAILS_REQUIRED");
    }

    await db.shg.update({
      where: { id: user.shgId },
      data: {
        bankAccountHolder,
        bankName,
        bankAccount,
        bankIfsc,
        upiId,
      },
    });

    await audit(user, "SHG_BANK_UPDATED", "shg", user.shgId, {
      bankName,
      bankIfsc,
      hasUpi: Boolean(upiId),
    });

    revalidatePath("/leader/payouts");
    revalidatePath("/member/pay");
    revalidatePath("/member/ledger");
    revalidatePath("/buyer/groups");

    target = flashUrl("/leader/payouts", { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl("/leader/payouts", { err: errorCode(error) });
  }
  redirect(target);
}


export async function reviewTaskUpdateAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  let target: string;
  try {
    const taskUpdateId = String(formData.get("taskUpdateId") ?? "");
    const decision =
      String(formData.get("decision") ?? "VERIFIED") === "REJECTED" ? "REJECTED" : "VERIFIED";
    const reason = String(formData.get("reason") ?? "");
    await reviewTaskUpdate({ taskUpdateId, decision, reason, actor: user });
    target = flashUrl("/leader/payouts", { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl("/leader/payouts", { err: errorCode(error) });
  }
  redirect(target);
}

export async function createPayoutBatchAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  let target: string;
  try {
    if (!user.shgId) throw new Error("NOT_FOUND");
    const startRaw = String(formData.get("periodStart") ?? "");
    const endRaw = String(formData.get("periodEnd") ?? "");
    const periodStart = new Date(startRaw);
    const periodEnd = new Date(endRaw);
    if (Number.isNaN(periodStart.getTime()) || Number.isNaN(periodEnd.getTime())) {
      throw new Error("INVALID_PERIOD");
    }
    const label =
      String(formData.get("periodLabel") ?? "").trim() ||
      `${startRaw.split("-").reverse().join("/")} – ${endRaw.split("-").reverse().join("/")}`;

    await createDraftPayoutBatch({
      shgId: user.shgId,
      periodStart,
      periodEnd,
      periodLabel: label,
      actor: user,
    });
    target = flashUrl("/leader/payouts", { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl("/leader/payouts", { err: errorCode(error) });
  }
  redirect(target);
}

export async function addBatchAdjustmentAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  let target: string;
  try {
    const batchId = String(formData.get("batchId") ?? "");
    const memberId = String(formData.get("memberId") ?? "");
    const amountStr = String(formData.get("amount") ?? "0").trim();
    const isNegative = amountStr.startsWith("-");
    const absPaise = rupeesToPaise(isNegative ? amountStr.slice(1) : amountStr);
    const amountPaise = isNegative ? -absPaise : absPaise;
    const reason = String(formData.get("reason") ?? "");
    await addBatchAdjustment({ batchId, memberId, amountPaise, reason, actor: user });
    target = flashUrl("/leader/payouts", { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl("/leader/payouts", { err: errorCode(error) });
  }
  redirect(target);
}

export async function finalizePayoutBatchAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  let target: string;
  try {
    const batchId = String(formData.get("batchId") ?? "");
    await finalizePayoutBatch({ batchId, actor: user });
    target = flashUrl("/leader/payouts", { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl("/leader/payouts", { err: errorCode(error) });
  }
  redirect(target);
}

export async function recordBatchTransferAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  let target: string;
  try {
    const itemId = String(formData.get("itemId") ?? "");
    const status = String(formData.get("status") ?? "PAID") === "FAILED" ? "FAILED" : "PAID";
    const utr = String(formData.get("utr") ?? "");
    const paidAtRaw = String(formData.get("paidAt") ?? "");
    const paidAt = paidAtRaw ? new Date(paidAtRaw) : new Date();
    const receiptUrl = String(formData.get("receiptUrl") ?? "");
    const failureReason = String(formData.get("failureReason") ?? "");
    await recordBatchTransferStatus({
      itemId,
      status,
      utr,
      paidAt,
      receiptUrl,
      failureReason,
      actor: user,
    });
    target = flashUrl("/leader/payouts", { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl("/leader/payouts", { err: errorCode(error) });
  }
  redirect(target);
}

/** Leader updates their own units produced via UnitStepper on /leader/update. */
export async function submitLeaderOwnUnitsAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  const orderId = String(formData.get("orderId") ?? "");
  const units = Number(formData.get("units") ?? 0);
  const clientId = String(formData.get("clientId") || `leader-own-${Date.now()}`);
  let target: string;
  try {
    if (!user.memberId) throw new Error("NOT_FOUND");
    await recordTaskUpdate({ memberId: user.memberId, orderId, units, clientId }, user);
    revalidatePath("/leader/update");
    revalidatePath(orderPath(orderId));
    revalidatePath("/leader/members");
    revalidatePath("/leader/payouts");
    target = flashUrl("/leader/update", { ok: "saved" });
  } catch (error) {
    target = flashUrl("/leader/update", { err: errorCode(error) });
  }
  redirect(target);
}

/** Leader updates the number of units produced for themselves or on behalf of a member. */
export async function recordLeaderUnitsAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  const orderId = String(formData.get("orderId") ?? "");
  const memberId = String(formData.get("memberId") ?? "");
  const units = Number(formData.get("units") ?? 0);
  const note = String(formData.get("note") ?? "").trim() || "Recorded by Leader";
  let target: string;
  try {
    if (!user.shgId) throw new Error("NOT_FOUND");
    const order = await db.order.findFirst({
      where: { id: orderId, shgId: user.shgId },
      select: { id: true },
    });
    if (!order) throw new Error("NOT_FOUND");
    await recordTaskUpdate(
      {
        memberId,
        orderId,
        units,
        clientId: `leader-${Date.now()}-${memberId.slice(-6)}`,
        note,
      },
      user,
    );
    revalidatePath(orderPath(orderId));
    revalidatePath("/leader/members");
    revalidatePath("/leader/payouts");
    target = flashUrl(orderPath(orderId), { ok: "saved" });
  } catch (error) {
    target = flashUrl(orderPath(orderId), { err: errorCode(error) });
  }
  redirect(target);
}

/** Leader creates an order on behalf of a buyer (follows the exact same order lifecycle). */
export async function createLeaderOrderAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  let target: string;
  try {
    if (!user.shgId) throw new Error("NOT_FOUND");
    const wantedBuyerId = String(formData.get("buyerId") ?? "").trim();
    const buyer = wantedBuyerId
      ? await db.buyer.findUnique({ where: { id: wantedBuyerId } })
      : await db.buyer.findFirst({ orderBy: { createdAt: "asc" } });
    if (!buyer) throw new Error("NOT_FOUND");

    const dueAt = new Date(String(formData.get("dueAt") ?? ""));
    if (Number.isNaN(dueAt.getTime())) throw new Error("TITLE_REQUIRED");

    const order = await createOrder(
      buyer.id,
      user.shgId,
      {
        title: String(formData.get("title") ?? ""),
        category: String(formData.get("category") ?? "GARMENTS") as Category,
        units: Number(formData.get("units") ?? 0),
        unitLabel: String(formData.get("unitLabel") ?? "pieces"),
        dueAt,
        materialPaise: rupeesToPaise(String(formData.get("material") ?? "0")),
        labourPaise: rupeesToPaise(String(formData.get("labour") ?? "0")),
        transportPaise: rupeesToPaise(String(formData.get("transport") ?? "0")),
        marginPct: Number(formData.get("marginPct") ?? 20),
      },
      user,
    );
    revalidatePath("/leader/orders");
    revalidatePath("/leader");
    target = flashUrl(orderPath(order.id), { ok: "orderCreated" });
  } catch (error) {
    target = flashUrl("/leader/new", { err: errorCode(error) });
  }
  redirect(target);
}

/** Leader updates a member's phone type (SMARTPHONE | KEYPAD). */
export async function updateMemberPhoneTypeAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  let target: string;
  try {
    if (!user.shgId) throw new Error("NOT_FOUND");
    const memberId = String(formData.get("memberId") ?? "");
    const phoneType = String(formData.get("phoneType") ?? "") === "KEYPAD" ? "KEYPAD" : "SMARTPHONE";
    const member = await db.member.findFirst({
      where: { id: memberId, shgId: user.shgId },
      select: { id: true },
    });
    if (!member) throw new Error("NOT_FOUND");
    await db.member.update({ where: { id: member.id }, data: { phoneType } });
    await audit(user, "MEMBER_PHONE_TYPE", "member", member.id, { phoneType });
    revalidatePath("/leader/members");
    revalidatePath("/leader/messages");
    target = flashUrl("/leader/members", { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl("/leader/members", { err: errorCode(error) });
  }
  redirect(target);
}

/** Leader creates or updates an SHG product in the persistent catalogue. */
export async function saveProductAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  let target: string;
  try {
    if (!user.shgId) throw new Error("NOT_FOUND");
    const productId = String(formData.get("productId") ?? "").trim();
    const name = String(formData.get("name") ?? "").trim();
    if (!name) throw new Error("TITLE_REQUIRED");

    const categoryRaw = String(formData.get("category") ?? "GARMENTS").toUpperCase();
    const category = (["GARMENTS", "FOOD", "HANDICRAFTS"].includes(categoryRaw)
      ? categoryRaw
      : "GARMENTS") as Category;

    const description = String(formData.get("description") ?? "").trim();
    const materialSpec = String(formData.get("materialSpec") ?? "").trim();
    const unitLabel = String(formData.get("unitLabel") ?? "piece").trim() || "piece";
    const rawMaterials = String(formData.get("rawMaterials") ?? "").trim();
    const stockQty = Math.max(0, Math.round(Number(formData.get("stockQty") ?? 0) || 0));
    const moq = Math.max(1, Math.round(Number(formData.get("moq") ?? 10) || 10));

    const imageUrlRaw = String(formData.get("imageUrl") ?? "").trim();
    let imageUrl: string | null = null;
    if (imageUrlRaw) {
      const validImage =
        imageUrlRaw.startsWith("data:image/") ||
        imageUrlRaw.startsWith("/images/") ||
        imageUrlRaw.startsWith("https://");
      if (!validImage || imageUrlRaw.length > 2_000_000) {
        throw new Error("INVALID_IMAGE");
      }
      imageUrl = imageUrlRaw;
    }

    const materialPaise = rupeesToPaise(String(formData.get("material") ?? "0"));
    const labourPaise = rupeesToPaise(String(formData.get("labour") ?? "0"));
    const packagingPaise = rupeesToPaise(String(formData.get("packaging") ?? "0"));
    const transportPaise = rupeesToPaise(String(formData.get("transport") ?? "0"));
    const overheadPaise = rupeesToPaise(String(formData.get("overhead") ?? "0"));
    const marginPct = Math.min(80, Math.max(0, Math.round(Number(formData.get("marginPct") ?? 20) || 0)));

    const manualPriceRaw = String(formData.get("price") ?? "").trim();
    const pricing = calculateSmartPrice({
      materialPaise,
      labourPaise,
      packagingPaise,
      transportPaise,
      overheadPaise,
      marginPct,
    });
    const pricePaise = manualPriceRaw ? rupeesToPaise(manualPriceRaw) : pricing.suggestedPricePaise;
    if (pricePaise <= 0) throw new Error("AMOUNT_REQUIRED");

    const data = {
      shgId: user.shgId,
      name,
      category,
      description: description || name,
      materialSpec,
      ...(imageUrl ? { imageUrl } : {}),
      unitLabel,
      materialPaise,
      labourPaise,
      packagingPaise,
      transportPaise,
      overheadPaise,
      marginPct,
      pricePaise,
      stockQty,
      moq,
      rawMaterials,
    };

    if (productId) {
      const existing = await db.product.findFirst({
        where: { id: productId, shgId: user.shgId },
        select: { id: true },
      });
      if (!existing) throw new Error("NOT_FOUND");
      await db.product.update({ where: { id: existing.id }, data });
      await audit(user, "PRODUCT_UPDATED", "product", existing.id, { name, pricePaise });
    } else {
      const created = await db.product.create({ data });
      await audit(user, "PRODUCT_CREATED", "product", created.id, { name, pricePaise });
    }

    revalidatePath("/leader/products");
    revalidatePath("/buyer/marketplace");
    target = flashUrl("/leader/products", { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl("/leader/products", { err: errorCode(error) });
  }
  redirect(target);
}

/** Toggle active visibility of a product in the SHG marketplace. */
export async function toggleProductActiveAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  let target: string;
  try {
    if (!user.shgId) throw new Error("NOT_FOUND");
    const productId = String(formData.get("productId") ?? "");
    const product = await db.product.findFirst({
      where: { id: productId, shgId: user.shgId },
      select: { id: true, active: true },
    });
    if (!product) throw new Error("NOT_FOUND");
    await db.product.update({ where: { id: product.id }, data: { active: !product.active } });
    revalidatePath("/leader/products");
    revalidatePath("/buyer/marketplace");
    target = flashUrl("/leader/products", { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl("/leader/products", { err: errorCode(error) });
  }
  redirect(target);
}

/** Leader records an SHG operational or raw material expense for financial transparency. */
export async function recordExpenseAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  let target: string;
  try {
    if (!user.shgId) throw new Error("NOT_FOUND");
    const categoryRaw = String(formData.get("category") ?? "RAW_MATERIAL").toUpperCase();
    const category = ["RAW_MATERIAL", "LABOUR", "PACKAGING", "TRANSPORT", "UTILITIES", "OTHER"].includes(categoryRaw)
      ? categoryRaw
      : "OTHER";
    const description = String(formData.get("description") ?? "").trim();
    if (!description) throw new Error("TITLE_REQUIRED");
    const amountPaise = rupeesToPaise(String(formData.get("amount") ?? "0"));
    if (amountPaise <= 0) throw new Error("AMOUNT_REQUIRED");
    const orderIdRaw = String(formData.get("orderId") ?? "").trim();
    const incurredAtRaw = String(formData.get("incurredAt") ?? "").trim();
    const incurredAt = incurredAtRaw ? new Date(incurredAtRaw) : new Date();

    const expense = await db.shgExpense.create({
      data: {
        shgId: user.shgId,
        orderId: orderIdRaw || null,
        category,
        description,
        amountPaise,
        recordedBy: user.displayName,
        incurredAt: Number.isNaN(incurredAt.getTime()) ? new Date() : incurredAt,
      },
    });
    await audit(user, "EXPENSE_RECORDED", "shg_expense", expense.id, { category, amountPaise });
    revalidatePath("/leader/payouts");
    revalidatePath("/leader");
    target = flashUrl("/leader/payouts", { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl("/leader/payouts", { err: errorCode(error) });
  }
  redirect(target);
}

/** Leader adds a raw material procurement request. */
export async function createProcurementAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  let target: string;
  try {
    if (!user.shgId) throw new Error("NOT_FOUND");
    const materialName = String(formData.get("materialName") ?? "").trim();
    if (!materialName) throw new Error("TITLE_REQUIRED");
    const quantity = Math.max(1, Math.round(Number(formData.get("quantity") ?? 1) || 1));
    const unit = String(formData.get("unit") ?? "kg").trim() || "kg";
    const estimatedUnitPaise = rupeesToPaise(String(formData.get("estimatedUnit") ?? "0"));
    const supplierName = String(formData.get("supplierName") ?? "").trim();
    const supplierPhone = String(formData.get("supplierPhone") ?? "").trim();
    const notes = String(formData.get("notes") ?? "").trim();
    const orderIdRaw = String(formData.get("orderId") ?? "").trim();

    const item = await db.rawMaterialRequest.create({
      data: {
        shgId: user.shgId,
        orderId: orderIdRaw || null,
        materialName,
        quantity,
        unit,
        estimatedUnitPaise,
        supplierName,
        supplierPhone,
        notes: notes || null,
        requestedBy: user.displayName,
        status: "NEEDED",
      },
    });
    await audit(user, "PROCUREMENT_CREATED", "raw_material_request", item.id, { materialName, quantity });
    revalidatePath("/leader/procurement");
    target = flashUrl("/leader/procurement", { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl("/leader/procurement", { err: errorCode(error) });
  }
  redirect(target);
}

/** Leader advances procurement status (NEEDED -> POOLED -> ORDERED -> RECEIVED). */
export async function updateProcurementStatusAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  let target: string;
  try {
    if (!user.shgId) throw new Error("NOT_FOUND");
    const requestId = String(formData.get("requestId") ?? "");
    const statusRaw = String(formData.get("status") ?? "").toUpperCase();
    if (!["NEEDED", "POOLED", "ORDERED", "RECEIVED"].includes(statusRaw)) {
      throw new Error("INVALID_STATUS");
    }
    const req = await db.rawMaterialRequest.findFirst({
      where: { id: requestId, shgId: user.shgId },
    });
    if (!req) throw new Error("NOT_FOUND");

    await db.rawMaterialRequest.update({
      where: { id: req.id },
      data: { status: statusRaw },
    });

    // When marked RECEIVED, optionally log expense if cost > 0 and checkbox selected
    const logExpense = String(formData.get("logExpense") ?? "") === "1";
    if (statusRaw === "RECEIVED" && logExpense && req.estimatedUnitPaise > 0) {
      await db.shgExpense.create({
        data: {
          shgId: user.shgId,
          orderId: req.orderId,
          category: "RAW_MATERIAL",
          description: `Procurement received: ${req.materialName} (${req.quantity} ${req.unit})`,
          amountPaise: req.quantity * req.estimatedUnitPaise,
          recordedBy: user.displayName,
        },
      });
    }

    await audit(user, "PROCUREMENT_STATUS", "raw_material_request", req.id, { status: statusRaw });
    revalidatePath("/leader/procurement");
    revalidatePath("/leader/payouts");
    target = flashUrl("/leader/procurement", { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl("/leader/procurement", { err: errorCode(error) });
  }
  redirect(target);
}

/** Leader records a group-level meeting minute / reminder. */
export async function saveGroupMinuteAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  let target: string;
  try {
    if (!user.shgId) throw new Error("NOT_FOUND");
    const title = String(formData.get("title") ?? "").trim();
    const text = String(formData.get("text") ?? "").trim();
    if (!text) throw new Error("TITLE_REQUIRED");
    const meetingDateRaw = String(formData.get("meetingDate") ?? "").trim();
    const meetingDate = meetingDateRaw ? new Date(meetingDateRaw) : new Date();
    const attendeesCount = Math.max(0, Math.round(Number(formData.get("attendeesCount") ?? 0) || 0));

    const minute = await db.minute.create({
      data: {
        shgId: user.shgId,
        title: title || "Group Meeting Record",
        text,
        meetingDate: Number.isNaN(meetingDate.getTime()) ? new Date() : meetingDate,
        attendeesCount: attendeesCount || null,
        createdBy: user.id,
      },
    });
    await audit(user, "GROUP_MINUTE_SAVED", "minute", minute.id, { title });
    revalidatePath("/leader/members");
    revalidatePath("/member");
    target = flashUrl("/leader/members", { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl("/leader/members", { err: errorCode(error) });
  }
  redirect(target);
}

/** Leader updates a buyer bulk enquiry status. */
export async function updateEnquiryStatusAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  let target: string;
  try {
    if (!user.shgId) throw new Error("NOT_FOUND");
    const enquiryId = String(formData.get("enquiryId") ?? "");
    const status = String(formData.get("status") ?? "").toUpperCase();
    if (!["NEW", "QUOTED", "CONVERTED", "CLOSED"].includes(status)) {
      throw new Error("INVALID_STATUS");
    }
    const existing = await db.bulkEnquiry.findFirst({
      where: { id: enquiryId, shgId: user.shgId },
    });
    if (!existing) throw new Error("NOT_FOUND");
    await db.bulkEnquiry.update({ where: { id: existing.id }, data: { status } });
    await audit(user, "ENQUIRY_STATUS", "bulk_enquiry", existing.id, { status });
    revalidatePath("/leader");
    target = flashUrl("/leader", { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl("/leader", { err: errorCode(error) });
  }
  redirect(target);
}
