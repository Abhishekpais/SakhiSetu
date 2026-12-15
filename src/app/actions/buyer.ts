"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth";
import { errorCode, flashUrl } from "@/lib/flash";
import { db } from "@/lib/db";
import { rupeesToPaise } from "@/lib/money";
import {
  approveSample,
  buyerApproveDelivery,
  createOrder,
  rateGroup,
  rejectSample,
  saveSampleFeedback,
} from "@/lib/services/orders";
import { markPaymentPaid, startPayment } from "@/lib/services/money";
import type { Category } from "@/lib/types";

export async function createOrderAction(formData: FormData): Promise<void> {
  const user = await requireRole("BUYER");
  let target: string;
  try {
    const wantedShgId = String(formData.get("shgId") ?? "");
    const shg = wantedShgId
      ? await db.shg.findUnique({ where: { id: wantedShgId } })
      : await db.shg.findFirst({ orderBy: { createdAt: "asc" } });
    if (!shg) throw new Error("NOT_FOUND");
    const dueAt = new Date(String(formData.get("dueAt") ?? ""));
    if (Number.isNaN(dueAt.getTime())) throw new Error("TITLE_REQUIRED");

    const order = await createOrder(
      user.buyerId ?? "",
      shg.id,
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
    target = flashUrl(`/buyer/orders/${order.id}`, { ok: "orderCreated" });
  } catch (error) {
    target = flashUrl("/buyer/new", { err: errorCode(error) });
  }
  redirect(target);
}

export async function approveSampleAction(formData: FormData): Promise<void> {
  const user = await requireRole("BUYER");
  const orderId = String(formData.get("orderId") ?? "");
  const advancePct = Number(formData.get("advancePct") ?? 30);
  let target: string;
  try {
    await approveSample(orderId, advancePct, user);
    target = flashUrl(`/buyer/orders/${orderId}`, { ok: "sampleApproved" });
  } catch (error) {
    target = flashUrl(`/buyer/orders/${orderId}`, { err: errorCode(error) });
  }
  redirect(target);
}

export async function payAction(formData: FormData): Promise<void> {
  const user = await requireRole("BUYER");
  const orderId = String(formData.get("orderId") ?? "");
  const kind = formData.get("kind") === "BALANCE" ? "BALANCE" : "ADVANCE";
  let target: string;
  try {
    const payment = await startPayment(orderId, kind, user);
    // Mock checkout: a real build hands off to Razorpay checkout and the
    // signature-verified webhook calls markPaymentPaid instead.
    await markPaymentPaid(payment.id, user);
    target = flashUrl(`/buyer/orders/${orderId}`, { ok: "paid" });
  } catch (error) {
    target = flashUrl(`/buyer/orders/${orderId}`, { err: errorCode(error) });
  }
  redirect(target);
}

export async function rejectSampleAction(formData: FormData): Promise<void> {
  const user = await requireRole("BUYER");
  const orderId = String(formData.get("orderId") ?? "");
  const reason = String(formData.get("reason") ?? "");
  let target: string;
  try {
    await rejectSample(orderId, reason, user);
    target = flashUrl(`/buyer/orders/${orderId}`, { ok: "sampleRejected" });
  } catch (error) {
    target = flashUrl(`/buyer/orders/${orderId}`, { err: errorCode(error) });
  }
  redirect(target);
}

export async function sampleFeedbackAction(formData: FormData): Promise<void> {
  const user = await requireRole("BUYER");
  const orderId = String(formData.get("orderId") ?? "");
  const feedback = String(formData.get("feedback") ?? "");
  let target: string;
  try {
    await saveSampleFeedback(orderId, feedback, user);
    target = flashUrl(`/buyer/orders/${orderId}`, { ok: "sampleFeedback" });
  } catch (error) {
    target = flashUrl(`/buyer/orders/${orderId}`, { err: errorCode(error) });
  }
  redirect(target);
}

export async function rateGroupAction(formData: FormData): Promise<void> {
  const user = await requireRole("BUYER");
  const orderId = String(formData.get("orderId") ?? "");
  const rating = Number(formData.get("rating") ?? 0);
  let target: string;
  try {
    await rateGroup(orderId, rating, user);
    target = flashUrl(`/buyer/orders/${orderId}`, { ok: "rated" });
  } catch (error) {
    target = flashUrl(`/buyer/orders/${orderId}`, { err: errorCode(error) });
  }
  redirect(target);
}

export async function approveDeliveryAction(formData: FormData): Promise<void> {
  const user = await requireRole("BUYER");
  const orderId = String(formData.get("orderId") ?? "");
  let target: string;
  try {
    await buyerApproveDelivery(orderId, user);
    target = flashUrl(`/buyer/orders/${orderId}`, { ok: "deliveryApproved" });
  } catch (error) {
    target = flashUrl(`/buyer/orders/${orderId}`, { err: errorCode(error) });
  }
  redirect(target);
}

/** Buyer submits a bulk enquiry / quotation request from the SHG Marketplace. */
export async function submitBulkEnquiryAction(formData: FormData): Promise<void> {
  const user = await requireRole("BUYER");
  let target: string;
  try {
    const shgId = String(formData.get("shgId") ?? "").trim();
    const productId = String(formData.get("productId") ?? "").trim() || null;
    const title = String(formData.get("title") ?? "").trim();
    const quantity = Math.max(1, Math.round(Number(formData.get("quantity") ?? 1) || 1));
    const targetPriceRaw = String(formData.get("targetPrice") ?? "").trim();
    const targetPricePaise = targetPriceRaw ? rupeesToPaise(targetPriceRaw) : null;
    const notes = String(formData.get("notes") ?? "").trim();

    if (!shgId || !title) throw new Error("TITLE_REQUIRED");
    const buyer = user.buyerId
      ? await db.buyer.findUnique({ where: { id: user.buyerId } })
      : null;

    const enquiry = await db.bulkEnquiry.create({
      data: {
        shgId,
        buyerId: buyer?.id ?? null,
        productId,
        buyerName: buyer?.org ?? user.displayName,
        buyerContact: buyer?.contact ?? user.loginId,
        title,
        quantity,
        targetPricePaise,
        notes: notes || null,
        status: "NEW",
      },
    });
    await audit(user, "BULK_ENQUIRY_CREATED", "bulk_enquiry", enquiry.id, { shgId, quantity });
    revalidatePath("/buyer/marketplace");
    revalidatePath("/leader");
    target = flashUrl("/buyer/marketplace", { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl("/buyer/marketplace", { err: errorCode(error) });
  }
  redirect(target);
}
